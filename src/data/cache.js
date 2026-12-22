// 浏览器本地缓存（IndexedDB）：校园数据、最近访问、人物形象。
const DB_NAME = 'ouc-online'; // 旧名字，不要改：改了用户存在本地的学校和人物形象就读不到了
const DB_VERSION = 2;
export const STORES = ['campus', 'meta', 'skins', 'raw']; // skins 是旧版方块皮肤，已不再使用，保留用户以前存的数据

let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('当前环境没有 IndexedDB'));
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(store, mode, fn) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(store, mode);
        const req = fn(t.objectStore(store));
        t.oncomplete = () => resolve(req?.result);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      }),
  );
}

export const idbGet = (store, key) => tx(store, 'readonly', (s) => s.get(key));
export const idbSet = (store, key, value) => tx(store, 'readwrite', (s) => s.put(value, key));
export const idbDelete = (store, key) => tx(store, 'readwrite', (s) => s.delete(key));
export const idbKeys = (store) => tx(store, 'readonly', (s) => s.getAllKeys());

// ---- 校园 ----
export const getCachedCampus = (id) => idbGet('campus', id).catch(() => null);
export const putCachedCampus = (campus) => idbSet('campus', campus.id, campus);

// ---- 最近访问 ----
export const MAX_RECENT = 50;

export async function getRecent() {
  return (await idbGet('meta', 'recent').catch(() => null)) || [];
}

export async function pushRecent(entry) {
  const list = (await getRecent()).filter((e) => e.id !== entry.id);
  list.unshift({
    id: entry.id,
    name: entry.name,
    city: entry.city || '',
    country: entry.country || '',
    at: Date.now(),
  });
  await putRecent(list);
  return list;
}

export const putRecent = (list) => idbSet('meta', 'recent', list.slice(0, MAX_RECENT));

// ---- 原始 OSM 数据（gzip 压缩后存）：转换规则升级时在本地重算，不用重新下载 ----
async function gzip(text) {
  if (typeof CompressionStream === 'undefined') return { encoding: 'none', data: text };
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return { encoding: 'gzip', data: await new Response(stream).blob() };
}
async function gunzip({ encoding, data }) {
  if (encoding !== 'gzip') return data;
  return new Response(data.stream().pipeThrough(new DecompressionStream('gzip'))).text();
}

/** @param {string} id @param {{raw:object, school:object, bounds:object}} entry */
export async function putCachedRaw(id, { raw, school, bounds }) {
  const packed = await gzip(JSON.stringify(raw));
  return idbSet('raw', id, { ...packed, school, bounds, savedAt: Date.now() });
}

/** @returns {Promise<{raw:object, school:object, bounds:object}|null>} */
export async function getCachedRaw(id) {
  const rec = await idbGet('raw', id).catch(() => null);
  if (!rec) return null;
  return { raw: JSON.parse(await gunzip(rec)), school: rec.school, bounds: rec.bounds };
}
