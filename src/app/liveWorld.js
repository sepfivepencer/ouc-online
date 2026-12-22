// 让校园跟着真实世界走：潮汐、空气、空间站、航班、当月的鸟和花、节假日和上下课，每样数据拿不到就退回通用的样子。
import { createBirds } from '../engine/birds.js';
import { createPeople } from '../engine/people.js';
import { createPlanes } from '../engine/planes.js';
import { guessKind } from '../engine/scenery.js';
import { hashString } from '../engine/rng.js';
import { snapshotBirds, fetchBirds, birdsFor, flowersFor } from '../life/nature.js';
import { timetableFor, dayInfo, rhythm, bellBetween, sectionName } from '../life/calendar.js';
import { ring } from '../life/bell.js';
import { fetchFlights, flightText, FLIGHTS_EVERY } from '../life/flights.js';
import { fetchMarine, marineAt, marineText, clockText } from '../weather/marine.js';
import { fetchAir, airAt, airText } from '../weather/airQuality.js';
import { moonAt } from '../weather/astro.js';

const REFRESH_MS = 30 * 60e3;
const inChina = (campus) => !campus.country || /中国|china/i.test(campus.country);

/**
 * @param {ReturnType<typeof import('./campusView.js').createCampusView>} view 已经 load 好的校园
 * @param {{onBell?:(text:string)=>void, onAir?:(air:object|null)=>void}} [opts] onAir：空气质量变了，天气面板要重新算能见度
 */
export function createLiveWorld(view, { onBell, onAir } = {}) {
  const { env, campus, result, scene, surroundings, nature, quality: q } = view;
  const s = view.config.voxelSize,
    smooth = view.style === 'smooth',
    at = campus.origin,
    china = inChina(campus);
  const table = timetableFor(campus.id),
    coast = surroundings?.coast;
  let disposed = false,
    marine = null,
    air = null,
    stations = [],
    look = null,
    pass = null,
    birds = null,
    people = null,
    birdRows = null;
  let month = 0,
    cold = null,
    day = null,
    dayKey = '',
    now = null,
    hour = env.time,
    tick = 0,
    passAt = -1e18;

  // ---- 数据 ----
  async function refresh() {
    const [m, a] = await Promise.all([coast?.forecast ? fetchMarine(coast.forecast) : null, fetchAir(at)]);
    if (disposed) return;
    marine = m ?? marine;
    air = a ?? air;
    onAir?.(airAt(air, env.time));
  }
  refresh();
  const timers = [setInterval(refresh, REFRESH_MS)];
  // 轨道计算的库单独下载，不拖慢打开
  import('../weather/stations.js')
    .then(async (m) => {
      const list = await m.fetchStations();
      if (!disposed) {
        look = m;
        stations = list;
      }
    })
    .catch((err) => console.warn('[空间站] 加载失败：', err.message));
  const planes = createPlanes(scene, at);
  const flights = async () => {
    if (document.hidden) return;
    const list = await fetchFlights(at);
    if (!disposed) planes.set(list);
  };
  flights();
  timers.push(setInterval(flights, FLIGHTS_EVERY));

  // ---- 鸟、花：换了月份就换一批 ----
  const water = campus.areas.some((a) => a.kind === 'water');
  async function settle(m) {
    month = m;
    const rows = nature ? snapshotBirds(nature, m, { coast: Boolean(coast) }) : await fetchBirds(at, m);
    if (disposed || m !== month) return;
    birdRows = birdsFor(rows, { coast: Boolean(coast), water });
    birds?.dispose();
    birds = createBirds(scene, view.materials.opaque, {
      birds: birdRows,
      world: view.world,
      areas: campus.areas,
      voxelSize: s,
      smooth,
      count: q.birds,
      seed: hashString(`${campus.id}-${m}`),
      shore: view.shore,
    });
    if (nature) {
      const list = flowersFor(nature.plants, m);
      live.flowers = list.map((f) => f.name);
      view.setFlowers(
        list.map((f) => f.colour),
        list.length ? Math.min(1, 0.25 + list.length * 0.25) : 0,
      );
    }
  }

  // ---- 人 ----
  const places = [
    ...result.buildings.map((b) => ({ kind: b.kind, x: (b.box.x0 + b.box.x1) / 2, z: (b.box.z0 + b.box.z1) / 2 })),
    ...result.landmarks.map((l) => ({ kind: guessKind(l.name), x: l.anchor.x, z: l.anchor.z })),
  ];
  const goalsOf = {
    meal: places.filter((p) => p.kind === 'canteen'),
    class: places.filter((p) => p.kind === 'teaching' || p.kind === 'library'),
    rest: places.filter((p) => p.kind === 'dormitory' || p.kind === 'residential'),
  };
  function dress(isCold) {
    cold = isCold;
    people?.dispose();
    people = createPeople(scene, view.materials.opaque, {
      campus,
      world: view.world,
      bounds: result.bounds,
      voxelSize: s,
      smooth,
      count: q.people,
      cold,
      seed: hashString(campus.id),
    });
  }

  function slow() {
    // 每半秒一次
    const { year, day: doy } = env.place,
      key = `${year}-${doy}`;
    if (key !== dayKey) {
      dayKey = key;
      const date = new Date(Date.UTC(year, 0, doy)).toISOString().slice(0, 10),
        m = Number(date.slice(5, 7));
      day = dayInfo(date, { china });
      if (m !== month) settle(m);
    }
    const chilly =
      env.season === 'winter' || (env.season !== 'summer' && Math.abs(at.lat) > 30 && (month <= 3 || month >= 11));
    if (chilly !== cold) dress(chilly);
    now = rhythm(table, day, env.time);
    if (marine) view.sea = marineAt(marine, env.time);
    const a = airAt(air, env.time);
    if (a && Math.abs(a.pm25 - (live.air?.pm25 ?? -99)) > 1.5) {
      live.air = a;
      onAir?.(a);
    }
    // 时间流动时不停地找下一次过境没有意义
    if (stations.length && !env.cycle && Math.abs(env.epoch - passAt) > 600e3) {
      passAt = env.epoch;
      pass = look.nextPass(stations, env.epoch, at);
    }
  }

  const live = {
    flowers: [],
    air: null,
    get birds() {
      return birds;
    },
    get people() {
      return people;
    },
    get planes() {
      return planes;
    },
    get rhythm() {
      return now;
    },
    get day() {
      return day;
    },
    /** @param {THREE.Vector3} focus */
    update(dt, focus) {
      if ((tick -= dt) <= 0) {
        tick = 0.5;
        slow();
      }
      const h = env.time,
        bell = h - hour < 0.2 ? bellBetween(table, day, hour, h) : null;
      hour = h;
      if (bell) {
        ring(bell.type);
        onBell?.(`🔔 ${sectionName(bell.section)}${bell.type}`);
      }
      const rain = Math.max(env.params.rain ?? 0, 0);
      birds?.update(dt, focus, { night: env.night, rain });
      const goals =
        now.meal && now.inClass == null ? goalsOf.meal : day.classes && h < 21 ? goalsOf.class : goalsOf.rest;
      people?.update(dt, focus, {
        crowd: now.crowd,
        rain,
        hurry: Boolean(now.next?.type === '上课' && now.next.hour - h < 0.15),
        goals,
      });
      const ms = env.epoch;
      planes.update(dt, Date.now(), view.camera, env); // 航班只有此刻的，画面调到别的钟点也照样按现在的位置画
      env.nightSky.setStations(
        look
          ? stations
              .map((st) => {
                const l = look.lookAt(st, ms, at);
                return l && { dir: l.dir, bright: look.brightness(l, env.sunDir.y) };
              })
              .filter((l) => l?.bright > 0.02)
          : [],
      );
    },
    /** 面板上「此刻」的几行 @returns {Array<[string, string]>} */
    lines() {
      const h = env.time,
        out = [];
      if (now) out.push(['🏫', `${now.text}${day.classes ? `（${table.short}）` : ''}`]);
      const sea = marineText(marine, h);
      if (sea) out.push(['🌊', sea]);
      const a = airText(airAt(air, h));
      if (a) out.push(['😷', a]);
      const moon = moonAt(env.epoch, at.lat, at.lon);
      out.push([
        moon.icon,
        `${moon.phase}，照亮 ${Math.round(moon.lit * 100)}%${moon.dir[1] > 0.02 ? '，现在在天上' : ''}`,
      ]);
      if (pass) {
        const local = (ms) => (((ms / 3600e3 + env.place.utcOffset) % 24) + 24) % 24,
          days =
            Math.floor(pass.start / 86400e3 + env.place.utcOffset / 24) -
            Math.floor(env.epoch / 86400e3 + env.place.utcOffset / 24);
        out.push([
          '🛰',
          `${['今天', '明天'][days] ?? '后天'} ${clockText(local(pass.start))} ${pass.name}飞过，最高 ${Math.round(pass.top)}°，抬头能看见`,
        ]);
      }
      if (birdRows && birds) out.push(['🐦', `${month} 月这一带的鸟：${birds.names.slice(0, 6).join('、')}`]);
      if (live.flowers.length) out.push(['🌼', `正在开的野花：${live.flowers.join('、')}`]);
      const p = planes.visible[0];
      if (p) out.push(['✈️', flightText(p)]);
      return out;
    },
    dispose() {
      disposed = true;
      timers.forEach(clearInterval);
      birds?.dispose();
      people?.dispose();
      planes.dispose();
    },
  };
  slow();
  return live;
}
