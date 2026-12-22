// 经纬度 <-> 本地米制坐标。OSM 数据和地标 manifest 都走这一个投影，保证两边对齐。
// 本地坐标：原点 = 学校中心；x 向东，z 向南（Three.js 里 -Z 是北），单位米。

const R = 6378137; // WGS-84 赤道半径
const DEG = Math.PI / 180;

/**
 * @param {{lat:number, lon:number}} origin
 */
export function createProjection(origin) {
  const k = Math.cos(origin.lat * DEG);
  return {
    origin: { lat: origin.lat, lon: origin.lon },
    /** @returns {[number, number]} [x, z] */
    toLocal(lat, lon) {
      return [(lon - origin.lon) * DEG * R * k, -(lat - origin.lat) * DEG * R];
    },
    /** @returns {{lat:number, lon:number}} */
    toLatLon(x, z) {
      return { lat: origin.lat - z / (DEG * R), lon: origin.lon + x / (DEG * R * k) };
    },
  };
}

/** 两个经纬度之间的近似距离（米），用来判断区域大小 */
export function distanceMeters(a, b) {
  const k = Math.cos(((a.lat + b.lat) / 2) * DEG);
  const dx = (b.lon - a.lon) * DEG * R * k;
  const dz = (b.lat - a.lat) * DEG * R;
  return Math.hypot(dx, dz);
}
