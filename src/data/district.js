// 校外街区（scripts/district.py 生成）：解开压缩的坐标，把校园边界里的那部分并进校园数据。

/** 分米、相对上一个点的差 -> 米 */
function unpack(list, from = 0) {
  const out = [];
  let x = 0,
    z = 0;
  for (let i = from; i < list.length; i += 2) {
    x += list[i];
    z += list[i + 1];
    out.push([x / 10, z / 10]);
  }
  return out;
}

/**
 * @param {any} raw district.json
 * @returns {{buildings:object[], roads:object[], yards:object[], stops:object[], gates:object[]}} 建筑和道路的格式与 campus.json 相同，多一个 inside（在校园边界里）
 */
export function expandDistrict(raw) {
  if (!raw) return null;
  return {
    buildings: raw.buildings.map((q, i) => {
      const [inside, levels, pitched, kind] = q;
      return {
        id: `district/${i}`,
        inside: inside === 1,
        kind: raw.kinds[kind],
        levels,
        levelsEstimated: true,
        height: levels * 3.3,
        footprint: unpack(q, 4),
        roofShape: pitched ? 'gabled' : 'flat',
        ...(pitched && raw.roof ? { roofColour: raw.roof } : {}),
      };
    }),
    roads: raw.roads.map((q, i) => ({
      id: `district/r${i}`,
      inside: q[0] === 1,
      width: q[1],
      kind: q[2],
      points: unpack(q, 3),
    })),
    yards: raw.yards.map(([inside, ring, ...holes]) => ({
      inside: inside === 1,
      polygon: unpack(ring),
      holes: holes.map((h) => unpack(h)),
    })),
    stops: raw.stops ?? [],
    gates: raw.gates ?? [],
  };
}

/** 边界里的校外房子、马路、水泥地并进校园：能碰撞、上小地图、和校园一起生成 */
export function mergeDistrict(campus, district) {
  if (!district) return campus;
  const inside = (list) => list.filter((q) => q.inside);
  return {
    ...campus,
    buildings: campus.buildings.concat(inside(district.buildings)),
    roads: campus.roads.concat(inside(district.roads)),
    areas: campus.areas.concat(
      inside(district.yards).map((y) => ({ kind: 'yard', polygon: y.polygon, holes: y.holes })),
    ),
  };
}
