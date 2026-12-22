import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { CHOICES, COLORS, PRESETS, normalizeAvatar, randomAvatar } from '../src/app/character/avatar.js';
import { createCharacter, animateCharacter, legPose, armPose } from '../src/app/character/model.js';
import { ANKLE } from '../src/app/character/body.js';
import { headPoint, faceZ } from '../src/app/character/head.js';

describe('avatar data', () => {
  it('fills missing fields and drops unknown values', () => {
    const a = normalizeAvatar({ hair: 'bob', top: 'armor', skin: 'red', blush: 'yes', extra: 1 });
    expect(a.hair).toBe('bob');
    expect(a.top).toBe('hoodie');
    expect(a.skin).toMatch(/^#[0-9a-f]{6}$/);
    expect(a.blush).toBe(true);
    expect(a).not.toHaveProperty('extra');
    expect(normalizeAvatar(null)).toEqual(normalizeAvatar({}));
  });
  it('presets only use known options and survive a round trip', () => {
    for (const p of PRESETS) {
      const { id, name, ...rest } = p;
      expect(normalizeAvatar(p), name).toEqual(rest);
    }
    expect(new Set(PRESETS.map((p) => p.id)).size).toBe(PRESETS.length);
  });
  it('random avatars are valid', () => {
    let s = 1;
    const rng = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 50; i++) {
      const a = randomAvatar(rng);
      expect(normalizeAvatar(a)).toEqual(a);
      for (const k of Object.keys(COLORS)) expect(COLORS[k]).toContain(a[k]);
    }
  });
});

describe('character model', () => {
  const variants = Object.entries(CHOICES).flatMap(([k, list]) => list.map(([v]) => [`${k}=${v}`, { [k]: v }]));
  it.each([
    ...variants,
    ['long hair under a cap', { hair: 'long', hat: 'cap' }],
    ['curly under a beanie', { hair: 'curly', hat: 'beanie' }],
  ])('%s builds clean geometry about 1.8 m tall', (name, a) => {
    const ch = createCharacter(a);
    const box = new THREE.Box3();
    ch.root.updateMatrixWorld(true);
    ch.root.traverse((o) => {
      if (!o.isMesh) return;
      const { position, normal, color, skinWeight } = o.geometry.attributes;
      for (const attr of [position, normal, color]) expect(attr.array.every(Number.isFinite)).toBe(true);
      if (o.isSkinnedMesh)
        for (let i = 0; i < skinWeight.count; i++)
          expect(skinWeight.getX(i) + skinWeight.getY(i) + skinWeight.getZ(i) + skinWeight.getW(i)).toBeCloseTo(1, 4);
      box.expandByObject(o, true);
    });
    expect(box.min.y).toBeGreaterThan(-0.03);
    expect(box.min.y).toBeLessThan(0.03);
    expect(box.max.y).toBeGreaterThan(1.75);
    expect(box.max.y).toBeLessThan(2.05);
    ch.dispose();
  });
  it('face features sit on the head surface', () => {
    const [x, y, z] = headPoint(0.4, 1.5);
    expect(faceZ(x, y)).toBeCloseTo(z, 5);
  });
});

describe('skeleton animation', () => {
  it('knees and elbows only bend the natural way', () => {
    for (const run of [0, 0.5, 1])
      for (let p = 0; p < Math.PI * 2; p += 0.1) {
        const l = legPose(p, run),
          a = armPose(p, run);
        expect(l.knee).toBeGreaterThan(0);
        expect(l.knee).toBeLessThan(2.4);
        expect(a.elbow).toBeLessThan(0);
        expect(a.elbow).toBeGreaterThan(-2);
      }
  });
  const simulate = (state, seconds, each) => {
    const ch = createCharacter(PRESETS[0]),
      v = new THREE.Vector3();
    let time = 0;
    for (let i = 0; i < seconds * 60; i++) {
      time += 1 / 60;
      animateCharacter(ch, { time, onGround: true, speed: 0, ...state(time) }, 1 / 60);
      ch.root.updateMatrixWorld(true);
      each?.(
        ['leftAnkle', 'rightAnkle'].map((n) => ch.joints[n].getWorldPosition(v).y),
        ch,
        time,
      );
    }
    return ch;
  };
  it('keeps a foot on the ground while walking and leaves it when sprinting', () => {
    simulate(
      () => ({ speed: 4.3 }),
      3,
      (y) => {
        expect(Math.min(...y)).toBeGreaterThan(ANKLE - 0.02);
        expect(Math.min(...y)).toBeLessThan(ANKLE + 0.03);
      },
    );
    let airborne = 0;
    simulate(
      () => ({ speed: 14 }),
      3,
      (y) => {
        expect(Math.min(...y)).toBeGreaterThan(ANKLE - 0.03);
        if (Math.min(...y) > ANKLE + 0.05) airborne++;
      },
    );
    expect(airborne).toBeGreaterThan(10);
  });
  it('crouches after a jump lands but ignores the short hop of a step', () => {
    let deepest = 9,
      still = 9;
    simulate(
      (t) => ({ onGround: t < 0.5 || t > 1.1 }),
      2,
      (_, ch, t) => {
        if (t > 1.1 && t < 1.5) deepest = Math.min(deepest, ch.joints.hips.position.y);
        if (t < 0.4) still = Math.min(still, ch.joints.hips.position.y);
      },
    );
    expect(deepest).toBeLessThan(still - 0.03);
    const ch = simulate((t) => ({ onGround: !(t > 1 && t < 1.05) }), 1.2);
    expect(ch.crouch).toBe(0);
  });
});
