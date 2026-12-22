// 天上的飞机：方向按真实位置，放在天空球里面，稍微放大好认。高空的拖着尾迹，夜里亮航行灯。
import * as THREE from 'three';
import { MeshBuilder, TILE_ID, hexRgb } from '../smooth/builder.js';
import { smoothGeometry } from '../smooth/geometry.js';
import { ellipsoid } from '../smooth/props.js';
import { flightAt, overhead } from '../life/flights.js';

const FAR = 3300; // 画在离镜头多远
const ZOOM = 2.4; // 真实的客机在一万米高空只有几个像素，放大一点
const TRAIL = 26,
  TRAIL_S = 42; // 尾迹段数、长度（秒）
const MAX = 8;

/** 单通道客机，机头朝 -z，长约 38 米 */
function planeGeometry() {
  const b = new MeshBuilder(),
    white = hexRgb('#f4f6f8'),
    grey = hexRgb('#c3cad2'),
    blue = hexRgb('#3a6ea8');
  ellipsoid(b, [0, 0, 0], [2, 2.1, 19], white);
  const both = (p, rgb) => {
    b.quad(p[0], p[1], p[2], p[3], rgb, TILE_ID.plaster);
    b.quad(p[3], p[2], p[1], p[0], rgb, TILE_ID.plaster);
  };
  for (const s of [-1, 1]) {
    both(
      [
        [s * 1.5, -0.8, -4],
        [s * 17.5, 0.4, 5.5],
        [s * 17.5, 0.4, 7],
        [s * 1.5, -0.8, 2.6],
      ],
      grey,
    );
    both(
      [
        [s * 0.8, 0.6, 14],
        [s * 6.4, 0.9, 17.6],
        [s * 6.4, 0.9, 18.8],
        [s * 0.8, 0.6, 17.6],
      ],
      grey,
    );
    ellipsoid(b, [s * 5.8, -1.9, -1.6], [1, 1, 2.2], grey, 0);
  }
  both(
    [
      [0, 1.4, 13],
      [0, 7.4, 17.8],
      [0, 7.4, 19.6],
      [0, 1.4, 17.8],
    ],
    blue,
  );
  return smoothGeometry(b.finish());
}

export function createPlanes(scene, origin) {
  const group = new THREE.Group();
  group.name = 'planes';
  scene.add(group);
  const geo = planeGeometry(),
    mat = new THREE.MeshLambertMaterial({ vertexColors: true, fog: false, transparent: true });
  const lampGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
  const slots = Array.from({ length: MAX }, () => {
    const body = new THREE.Mesh(geo, mat.clone());
    const trail = new THREE.BufferGeometry(),
      n = (TRAIL + 1) * 2;
    trail.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const fade = new Float32Array(n * 4).fill(1);
    for (let i = 0; i <= TRAIL; i++)
      for (const k of [0, 1]) fade[(i * 2 + k) * 4 + 3] = Math.min(1, i / 2) * (1 - i / TRAIL) ** 1.3;
    trail.setAttribute('color', new THREE.BufferAttribute(fade, 4));
    trail.setIndex(
      Array.from({ length: TRAIL }, (_, i) => [i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2]).flat(),
    );
    const ribbon = new THREE.Mesh(
      trail,
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        fog: false,
        side: THREE.DoubleSide,
      }),
    );
    const lamp = new THREE.Points(
      lampGeo,
      new THREE.PointsMaterial({
        color: '#fff4e0',
        size: 3.2,
        sizeAttenuation: false,
        transparent: true,
        depthWrite: false,
        fog: false,
      }),
    );
    for (const m of [body, ribbon, lamp]) {
      m.frustumCulled = false;
      group.add(m);
    }
    return { body, ribbon, lamp };
  });
  const here = new THREE.Vector3(),
    ahead = new THREE.Vector3(),
    a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    side = new THREE.Vector3();
  /** 真实位置（米）-> 天空上的点：方向不变，远近压到 FAR 附近 */
  const project = (p, out) => out.set(p.x, p.y, p.z).multiplyScalar(FAR / p.distance);
  let flights = null,
    time = 0;
  return {
    set(list) {
      flights = list;
    },
    /** 看得见的飞机 */
    visible: [],
    update(dt, ms, camera, { night, params }) {
      time += dt;
      const clear = 1 - Math.min(1, Math.max(0, (params.cloud - 0.55) / 0.35)) * 0.95,
        sky = clear * (1 - params.haze * 0.8);
      const list = (this.visible = sky < 0.12 ? [] : overhead(flights, ms, origin, MAX));
      group.position.copy(camera.position);
      slots.forEach(({ body, ribbon, lamp }, i) => {
        const p = list[i],
          on = Boolean(p);
        body.visible = on;
        ribbon.visible = on && p.flight.alt > 8200;
        lamp.visible = on && night > 0.3;
        if (!on) return;
        const f = p.flight,
          scale = (FAR / p.distance) * ZOOM;
        project(p, here);
        project(flightAt(f, ms + 1000, origin), ahead);
        body.position.copy(here);
        body.scale.setScalar(scale);
        body.up.set(0, 1, 0);
        body.rotation.set(0, (-f.track * Math.PI) / 180, 0);
        body.material.opacity = sky * (1 - night * 0.75);
        lamp.position.copy(here);
        lamp.material.opacity = night * sky * (Math.sin(time * 5.2 + i * 2) > 0.86 ? 1 : 0.4);
        if (!ribbon.visible) return;
        const pos = ribbon.geometry.attributes.position;
        for (let k = 0; k <= TRAIL; k++) {
          const back = 0.35 + (k / TRAIL) * TRAIL_S,
            q = flightAt(f, ms - back * 1000, origin);
          project(q, a);
          project(flightAt(f, ms - (back + 1) * 1000, origin), b);
          side
            .copy(a)
            .sub(b)
            .cross(a)
            .normalize()
            .multiplyScalar((FAR / q.distance) * (9 + back * 2.2));
          pos.setXYZ(k * 2, a.x + side.x, a.y + side.y, a.z + side.z);
          pos.setXYZ(k * 2 + 1, a.x - side.x, a.y - side.y, a.z - side.z);
        }
        pos.needsUpdate = true;
        ribbon.material.opacity = 0.75 * sky * (1 - night * 0.88);
      });
    },
    dispose() {
      for (const s of slots) {
        s.body.material.dispose();
        s.ribbon.geometry.dispose();
        s.ribbon.material.dispose();
        s.lamp.material.dispose();
      }
      geo.dispose();
      mat.dispose();
      lampGeo.dispose();
      group.removeFromParent();
    },
  };
}
