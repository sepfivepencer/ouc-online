// 账号：登录后把角色和去过的学校同步到云端（接口在 api/）。没登录、没配置接口、接口打不开时，一切照旧存在这台设备上。
import { clearAvatar, decodeAvatar, encodeAvatar, saveAvatar, savedAvatar } from './character/avatar.js';
import { MAX_RECENT, getRecent, putRecent } from '../data/cache.js';

/** 账号接口的地址；构建时用 VITE_API_URL 配置，不配就没有登录按钮 */
const API_URL = import.meta.env?.VITE_API_URL || '';
/** 登录过才会去问接口，没登录的人打开网站不多一次请求 */
const LOGGED_IN = 'account-logged-in';
/** 角色改了但还没传上去；关掉网页也记得，下次打开再传 */
const UNSAVED = 'account-avatar-unsaved';
/** 捏脸时连着点很多下，停下来这么久（毫秒）才上传 */
const SAVE_DELAY = 1500;

/**
 * 合并两边去过的学校：同一所取较新的一次。
 * @returns {{merged:object[], upload:object[]}} upload 是云端没有或比云端新的
 */
export function mergeSchools(local, cloud) {
  const inCloud = new Map(cloud.map((s) => [s.id, s]));
  const upload = local.filter((s) => !(inCloud.get(s.id)?.at >= s.at));
  const newer = new Set(upload.map((s) => s.id));
  const merged = [...upload, ...cloud.filter((s) => !newer.has(s.id))].sort((a, b) => b.at - a.at).slice(0, MAX_RECENT);
  return { merged, upload };
}

/** 这台设备上的数据。测试里换成假的 */
const device = {
  avatarCode: async () => {
    const a = await savedAvatar();
    return a && encodeAvatar(a);
  },
  setAvatarCode: (code) => saveAvatar(decodeAvatar(code)),
  clearAvatar,
  getRecent: () => getRecent(),
  putRecent: (list) => putRecent(list).catch(() => {}),
};

/**
 * status：off 没配置接口，out 没登录，loading 正在连接，in 已登录，offline 登录过但现在连不上
 */
export function createAccount({
  api = API_URL,
  local = device,
  storage = safeStorage(),
  fetchImpl = (...a) => fetch(...a),
  delay = SAVE_DELAY,
} = {}) {
  let state = { status: api ? 'out' : 'off', name: '', nickname: null, replaced: null };
  const listeners = new Set();
  const set = (patch) => {
    state = { ...state, ...patch };
    for (const fn of listeners) fn(state);
  };
  let timer = 0,
    latest = null;

  async function call(method, path, body) {
    const res = await fetchImpl(api + path, {
      method,
      credentials: 'include',
      keepalive: method !== 'GET',
      ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `HTTP ${res.status}`);
    return res.status === 204 ? null : res.json();
  }

  async function uploadAvatar(code) {
    latest = code;
    storage.setItem(UNSAVED, '1');
    await call('PUT', '/me/avatar', { avatar: code });
    if (latest === code) storage.removeItem(UNSAVED); // 上传途中又改了的话，还算没传完
  }
  const quietly = (promise) =>
    promise.catch((err) => console.warn('[账号] 这次没有存到云端，下次打开网站会再试：', err));

  /** 把云端和这台设备对齐。fresh：刚刚登录，这台设备上的角色可能是登录前捏的 */
  async function sync(me, fresh) {
    const mine = await local.avatarCode();
    const unsaved = !fresh && storage.getItem(UNSAVED);
    const cloud = decodeAvatar(me.avatar) && me.avatar;
    let replaced = null;
    if (mine && (!cloud || unsaved)) await quietly(uploadAvatar(mine));
    else if (cloud && cloud !== mine) {
      await local.setAvatarCode(cloud);
      if (fresh) replaced = mine;
    }
    if (fresh && cloud) storage.removeItem(UNSAVED);
    const { merged, upload } = mergeSchools(await local.getRecent(), me.schools);
    await local.putRecent(merged);
    if (upload.length) await quietly(call('POST', '/me/schools', upload.slice(0, MAX_RECENT)));
    set({ status: 'in', name: me.user.name, nickname: me.user.nickname ?? null, replaced });
  }

  const forget = () => {
    clearTimeout(timer);
    storage.removeItem(LOGGED_IN);
    storage.removeItem(UNSAVED);
    set({ status: 'out', name: '', nickname: null, replaced: null });
  };

  return {
    get state() {
      return state;
    },
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    loginUrl: `${api}/auth/github`,
    /** 聊天室的地址；没配置接口就没有聊天室 @param {string|null} roomId chatRoom.js 里 roomIdOf 的结果 */
    roomUrl: (roomId) => (api && roomId ? `${api.replace(/^http/, 'ws')}/rooms/${roomId}` : null),
    /** 打开网站时调用一次。fresh：刚从 GitHub 登录回来 */
    async start({ fresh = false } = {}) {
      if (!api) return;
      if (fresh) storage.setItem(LOGGED_IN, '1');
      if (!storage.getItem(LOGGED_IN)) return;
      set({ status: 'loading' });
      let me;
      try {
        me = await call('GET', '/me');
      } catch (err) {
        console.warn('[账号] 连不上账号服务：', err);
        return set({ status: 'offline' });
      }
      if (me.user) await sync(me, fresh);
      else forget(); // 登录过期，或者在别的设备上删了账号
    },
    /** 收件箱的地址，私聊从那里推过来 */
    inboxUrl: api && `${api.replace(/^http/, 'ws')}/inbox`,
    /** 带着登录状态调用接口；失败时抛出的错误可以直接给用户看 */
    request: call,
    /** 往邮箱发一封 6 位验证码 */
    sendCode: (email) => call('POST', '/auth/email', { email }),
    /** 填对验证码就登录 */
    async loginWithCode(email, code) {
      await call('POST', '/auth/email/verify', { email, code });
      await this.start({ fresh: true });
    },
    /** 起昵称或改昵称，聊天室里别人看到的是它 */
    async setNickname(nickname) {
      set({ nickname: (await call('PUT', '/me/nickname', { nickname })).nickname });
    },
    /** 捏脸面板每次改动后调用 */
    avatarChanged(avatar) {
      if (!storage.getItem(LOGGED_IN)) return;
      storage.setItem(UNSAVED, '1');
      if (state.replaced) set({ replaced: null });
      clearTimeout(timer);
      if (state.status === 'in') timer = setTimeout(() => quietly(uploadAvatar(encodeAvatar(avatar))), delay);
    },
    /** 打开一所学校后调用；没传上去也不要紧，下次打开网站时会对齐 */
    schoolVisited({ id, name, city = '', country = '' }) {
      if (state.status === 'in') quietly(call('POST', '/me/schools', [{ id, name, city, country, at: Date.now() }]));
    },
    /** 登录时云端的角色盖掉了这台设备上的，换回来 */
    async restoreReplaced() {
      const code = state.replaced;
      if (!code) return;
      await local.setAvatarCode(code);
      set({ replaced: null });
      await uploadAvatar(code);
    },
    /** 退出。这台设备上的角色和记录一起清掉，免得混进下一个登录的人的账号；云端的还在 */
    async logout() {
      clearTimeout(timer);
      if (storage.getItem(UNSAVED)) await uploadAvatar(await local.avatarCode());
      await call('POST', '/auth/logout');
      await local.clearAvatar();
      await local.putRecent([]);
      forget();
    },
    /** 删除账号和云端的全部数据；这台设备上的留着，和没登录时一样 */
    async remove() {
      await call('DELETE', '/me');
      forget();
    },
  };
}

/** 隐私模式下 localStorage 可能直接抛错：退回到只在这次打开时有效 */
export function safeStorage() {
  try {
    globalThis.localStorage.getItem(LOGGED_IN);
    return globalThis.localStorage;
  } catch {
    const m = new Map();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
  }
}

/** 整个网站共用一个 */
export const account = createAccount();

/** 从 GitHub 登录回来时网址里带着结果（?login=ok），读出来并从网址里去掉 */
export function takeLoginResult() {
  const url = new URL(location.href),
    result = url.searchParams.get('login');
  if (!result) return null;
  url.searchParams.delete('login');
  history.replaceState(null, '', url);
  return result;
}
