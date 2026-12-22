// 圆润的卡通人物：骨架（髋、膝、踝、肩、肘、腕、颈）+ 程序生成的形状 + 公式驱动的动作。
import * as THREE from 'three';
import { normalizeAvatar } from './avatar.js';
import { buildHead } from './head.js';
import { RIG, buildTorso, buildArm, buildLeg } from './body.js';

/** 标准材质 + 一点自发光补光，暗处也看得清脸，过渡更柔和 */
function softMaterial(roughness, fill) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness: 0 });
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * ${fill.toFixed(3)};`,
    );
  };
  m.customProgramCacheKey = () => `soft-${fill}`;
  return m;
}

/** 角色朝 +z，右手在 -x 一侧 */
const SIDES = [
  ['right', -1],
  ['left', 1],
];

/** @param {object} avatar 见 avatar.js */
export function createCharacter(avatar) {
  const a = normalizeAvatar(avatar);
  const mats = { matte: softMaterial(0.62, 0.07), gloss: softMaterial(0.12, 0.07) };
  const root = new THREE.Group();
  root.name = 'character';
  const joints = {};
  const joint = (name, parent, x, y, z) => {
    const g = new THREE.Bone();
    g.name = name;
    g.position.set(x, y, z);
    parent.add(g);
    return (joints[name] = g);
  };
  // 先搭好整副骨架，再往上蒙皮
  const hips = joint('hips', root, 0, RIG.hipY, 0);
  const spine = joint('spine', hips, 0, 0, 0);
  const head = joint('head', spine, 0, RIG.neck, 0);
  for (const [side, s] of SIDES) {
    joint(`${side}Arm`, spine, s * RIG.shoulder[0], RIG.shoulder[1], 0);
    joint(`${side}Elbow`, joints[`${side}Arm`], 0, -RIG.upperArm, 0);
    joint(`${side}Wrist`, joints[`${side}Elbow`], 0, -RIG.foreArm, 0);
    joint(`${side}Leg`, hips, s * RIG.leg, 0, 0);
    joint(`${side}Knee`, joints[`${side}Leg`], 0, -RIG.thigh, 0);
    joint(`${side}Ankle`, joints[`${side}Knee`], 0, -RIG.shin, 0);
  }
  root.updateMatrixWorld(true);
  buildTorso([spine, joints.rightLeg, joints.leftLeg], a, mats);
  for (const [side, s] of SIDES) {
    buildArm(
      ['Arm', 'Elbow', 'Wrist'].map((n) => joints[side + n]),
      s,
      a,
      mats,
    );
    buildLeg(
      ['Leg', 'Knee', 'Ankle'].map((n) => joints[side + n]),
      s,
      a,
      mats,
    );
  }
  const skull = new THREE.Group();
  skull.position.y = RIG.headUp;
  skull.scale.setScalar(RIG.headScale);
  head.add(skull);
  const lids = buildHead(skull, a, mats);
  const ch = {
    root,
    joints,
    lids,
    avatar: a,
    phase: 0,
    move: 0,
    run: 0,
    air: 0,
    crouch: 0,
    slide: 0,
    fall: 0,
    lean: 0,
    blink: 2,
    dispose() {
      root.traverse((o) => {
        o.geometry?.dispose();
        o.skeleton?.dispose();
      });
      mats.matte.dispose();
      mats.gloss.dispose();
    },
  };
  animateCharacter(ch, { speed: 0, onGround: true, time: 0 }, 0);
  return ch;
}

/** 睁眼时眼皮前缘在瞳孔上方，闭眼转到下面（弧度） */
const LID_OPEN = -0.66,
  LID_SHUT = 0.5;

/**
 * 一条腿在步态周期里的关节角。phase 是这条腿的相位，run：0 走 ~ 1 冲刺。
 * cos>0 的半个周期腿往前摆，弯膝抬脚；往后蹬时膝盖接近伸直。
 * 返回弧度：hip 负数向前，knee ≥ 0 向后弯，ankle 让脚掌落地时放平、离地时脚尖朝下。
 */
export function legPose(phase, run) {
  const s = Math.sin(phase),
    c = Math.cos(phase),
    lift = Math.max(0, c);
  const hip = -(0.46 + 0.42 * run) * s - 0.05 - 0.3 * run * Math.max(0, s) - 0.12 * run;
  const knee =
    0.1 +
    0.2 * run +
    (0.8 + 0.95 * run) * lift ** 1.4 +
    0.45 * run * Math.max(0, s) * (1 - lift) +
    0.1 * Math.max(0, -s);
  const ankle = THREE.MathUtils.clamp(
    -(hip + knee) * (1 - lift) + 0.35 * lift + 0.45 * Math.max(0, -s) * (1 - lift),
    -0.5,
    0.75,
  );
  return { hip, knee, ankle };
}
/** 手臂和同侧的腿反相；冲刺时手肘弯到接近直角，前后大幅摆动 */
export function armPose(phase, run) {
  const s = Math.sin(phase);
  return {
    shoulder: (0.48 + 0.55 * run) * s + 0.18 * run,
    elbow: -(0.3 + 1.25 * run) - 0.25 * Math.max(0, -s),
    wrist: -0.1 * s - 0.15 * run,
  };
}
/** 滑铲姿势：[关节, 绕 x, y, z]。左腿伸直在前，右腿收起，身体后仰，右手向后撑地，左手往前平衡 */
const SLIDE_POSE = [
  ['spine', -0.5, 0.12, 0.06],
  ['head', 0.42, -0.1, -0.04],
  ['leftLeg', -1.5, 0.05, 0.1],
  ['leftKnee', 0.12, 0, 0],
  ['leftAnkle', 0.1, 0, 0],
  ['rightLeg', -1.3, -1.45, -0.1],
  ['rightKnee', 1.75, 0, 0],
  ['rightAnkle', 0.65, 0, 0], // 小腿横着折到左腿下面
  ['rightArm', 0.75, 0, -0.62],
  ['rightElbow', -0.2, 0, 0],
  ['rightWrist', -0.5, 0, 0],
  ['leftArm', -0.95, 0, 0.5],
  ['leftElbow', -0.75, 0, 0],
  ['leftWrist', 0, 0, 0],
];
const SLIDE_HIP_Y = 0.2;
/** 在当前动作上按比例 w 混入滑铲姿势；轻微颤动让滑行不像定格 */
function blendSlide(j, w, t) {
  const { lerp } = THREE.MathUtils;
  for (const [n, x, y, z] of SLIDE_POSE) {
    const r = j[n].rotation;
    r.set(lerp(r.x, x, w), lerp(r.y, y, w), lerp(r.z, z, w));
  }
  j.spine.rotation.x += 0.015 * w * Math.sin(t * 38);
  j.hips.position.y = lerp(j.hips.position.y, SLIDE_HIP_Y + 0.006 * Math.sin(t * 45), w);
  j.hips.rotation.set(lerp(j.hips.rotation.x, 0, w), lerp(j.hips.rotation.y, 0.28, w), lerp(j.hips.rotation.z, 0, w));
}
/** 从髋到脚踝的竖直距离 */
const reach = (l) => RIG.thigh * Math.cos(l.hip) + RIG.shin * Math.cos(l.hip + l.knee);

/**
 * 动作：待机、走、冲刺、跳、落地缓冲、滑铲、转弯侧身、眨眼。
 * state: { speed (m/s), onGround, time, turn? (转身角速度，弧度/秒), sliding? }
 */
export function animateCharacter(ch, state, dt) {
  const j = ch.joints,
    t = state.time,
    v = state.speed,
    { lerp, clamp, smoothstep } = THREE.MathUtils,
    k = 1 - Math.exp(-dt * 11);
  ch.move = lerp(ch.move, Math.min(1, v / 2.5), k);
  ch.run = lerp(ch.run, smoothstep(v, 4.8, 11), k);
  // 走上台阶时会离地一两帧，超过 0.08 秒才算跳起
  if (state.onGround) {
    if (ch.fall > 0.25) ch.crouch = Math.min(1, ch.fall * 1.5);
    ch.fall = 0;
  } else ch.fall += dt;
  ch.air = lerp(ch.air, ch.fall > 0.08 ? 1 : 0, 1 - Math.exp(-dt * 16));
  ch.crouch *= Math.exp(-dt * 9);
  ch.slide = lerp(ch.slide, state.sliding ? 1 : 0, 1 - Math.exp(-dt * (state.sliding ? 18 : 11)));
  ch.lean = lerp(ch.lean, clamp((state.turn ?? 0) / 7, -1, 1) * ch.move, 1 - Math.exp(-dt * 8));
  ch.phase += (dt * (v * 3)) / (1 + v * 0.1); // 越快步频越高，但不成比例，免得腿抡成风车
  const { move, run, air } = ch,
    still = 1 - move,
    breath = Math.sin(t * 2) * still;
  const squat = 0.55 * ch.crouch * (1 - 0.5 * run) + 0.035 * still;

  const legs = {};
  for (const [side, s] of SIDES) {
    const p = ch.phase + (s > 0 ? Math.PI : 0),
      l = legPose(p, run),
      a = armPose(p, run);
    // 空中：一条腿收起，一条腿拖后，手臂张开
    const jump = s < 0 ? { hip: -1.05, knee: 1.35, ankle: 0.35 } : { hip: 0.12, knee: 0.75, ankle: 0.5 };
    const crouch = { hip: -squat, knee: squat * 2, ankle: -squat };
    const leg = (legs[side] = {});
    for (const n of ['hip', 'knee', 'ankle']) leg[n] = lerp(l[n] * move + crouch[n], jump[n], air);
    j[`${side}Leg`].rotation.set(leg.hip, s * 0.14 * still, s * 0.055 * still);
    j[`${side}Knee`].rotation.x = leg.knee;
    j[`${side}Ankle`].rotation.x = leg.ankle;
    j[`${side}Arm`].rotation.set(
      lerp(a.shoulder * move, s < 0 ? -0.8 : -0.3, air),
      0,
      s * (0.17 + 0.02 * breath + 0.05 * run + 0.8 * air + 0.3 * ch.crouch),
    );
    j[`${side}Elbow`].rotation.set(lerp(lerp(-0.26, a.elbow, move), -0.75, air), 0, -s * 0.22 * run * move);
    j[`${side}Wrist`].rotation.set(a.wrist * move, 0, 0);
  }
  // 髋部高度由着地的那条腿决定，脚底始终贴地；冲刺时两腿张到最开的瞬间腾空
  const ground = Math.max(reach(legs.right), reach(legs.left)) - (RIG.thigh + RIG.shin);
  const s = Math.sin(ch.phase),
    c = Math.cos(ch.phase);
  j.hips.position.y = RIG.hipY + lerp(ground + 0.1 * run * move * s * s, 0, air);
  j.hips.rotation.set(0, 0.12 * move * s, 0.03 * move * c - 0.2 * ch.lean + 0.012 * Math.sin(t * 0.9) * still);
  j.spine.rotation.set(
    (0.04 + 0.3 * run) * move + 0.08 * air + 0.35 * ch.crouch,
    -(0.2 + 0.14 * run) * move * s,
    -0.04 * move * c - 0.08 * ch.lean,
  );
  j.spine.scale.set(1, 1 + 0.006 * breath, 1 + 0.01 * breath);
  // 头保持看前方，待机时偶尔左右看
  j.head.rotation.set(
    -0.75 * j.spine.rotation.x + 0.025 * Math.sin(ch.phase * 2) * move,
    (0.1 + 0.1 * run) * move * s + 0.2 * Math.sin(t * 0.55) * Math.sin(t * 0.23) * still,
    0.16 * ch.lean + 0.03 * Math.sin(t * 0.8) * still,
  );
  if (ch.slide > 1e-3) blendSlide(j, ch.slide, t);
  // 眨眼：每隔 2~6 秒一次，每次约 0.16 秒
  ch.blink -= dt;
  if (ch.blink < -0.16) ch.blink = 2 + 4 * Math.abs(Math.sin(t * 12.9898));
  const shut = ch.blink < 0 ? Math.sin((-ch.blink / 0.16) * Math.PI) : 0;
  for (const l of ch.lids) l.rotation.x = lerp(LID_OPEN, LID_SHUT, shut);
}
