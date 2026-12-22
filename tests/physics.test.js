import { describe, it, expect } from 'vitest';
import { World } from '../src/engine/world.js';
import { stepBody, collides, standHeight } from '../src/engine/physics.js';
import { raycastVoxels } from '../src/engine/raycast.js';
import { SPEED, moveSpeed } from '../src/app/player.js';

function flat() {
  const w = new World();
  for (let x = -10; x < 10; x++) for (let z = -10; z < 10; z++) w.set(x, 0, z, 2);
  return w;
}
const run = (w, b, t, dt = 1 / 60) => {
  for (let i = 0; i < t / dt; i++) stepBody(w, b, dt);
};

describe('physics', () => {
  it('falls and lands on the ground', () => {
    const w = flat();
    const b = { pos: { x: 0.5, y: 5, z: 0.5 }, vel: { x: 0, y: 0, z: 0 }, onGround: false };
    run(w, b, 2);
    expect(b.pos.y).toBeCloseTo(1, 5);
    expect(b.onGround).toBe(true);
  });
  it('stops at walls', () => {
    const w = flat();
    for (let y = 1; y < 4; y++) for (let z = -5; z < 5; z++) w.set(3, y, z, 82);
    const b = { pos: { x: 0.5, y: 1, z: 0.5 }, vel: { x: 5, y: 0, z: 0 }, onGround: true };
    for (let i = 0; i < 60; i++) {
      b.vel.x = 5;
      stepBody(w, b, 1 / 60);
    }
    expect(b.pos.x).toBeLessThan(3 - 0.29);
    expect(b.pos.x).toBeGreaterThan(2.6);
    expect(collides(w, b.pos)).toBe(false);
  });
  it('sprints much faster than walking, slower indoors, without going through thin walls', () => {
    expect(moveSpeed(false, false)).toBe(SPEED.walk);
    expect(moveSpeed(true, false)).toBeGreaterThan(SPEED.walk * 3);
    expect(moveSpeed(true, true)).toBeLessThan(moveSpeed(true, false));
    const w = flat();
    for (let y = 1; y < 4; y++) for (let z = -5; z < 5; z++) w.set(8, y, z, 82);
    const b = { pos: { x: -5, y: 1, z: 0.5 }, vel: { x: 0, y: 0, z: 0 }, onGround: true };
    for (let i = 0; i < 240; i++) {
      b.vel.x = moveSpeed(true, false);
      stepBody(w, b, 1 / 120);
    }
    expect(b.pos.x).toBeGreaterThan(7.6);
    expect(b.pos.x).toBeLessThan(7.71);
  });
  it('steps up one block automatically but not two', () => {
    const w = flat();
    w.set(2, 1, 0, 17);
    const b = { pos: { x: 0.5, y: 1, z: 0.5 }, vel: { x: 4, y: 0, z: 0 }, onGround: true };
    let maxY = 0;
    for (let i = 0; i < 60; i++) {
      b.vel.x = 4;
      stepBody(w, b, 1 / 60);
      maxY = Math.max(maxY, b.pos.y);
    }
    expect(maxY).toBeCloseTo(2, 5); // 走上台阶，再从另一边下来
    expect(b.pos.x).toBeGreaterThan(3.5);
    const w2 = flat();
    w2.set(2, 1, 0, 17);
    w2.set(2, 2, 0, 17);
    const c = { pos: { x: 0.5, y: 1, z: 0.5 }, vel: { x: 4, y: 0, z: 0 }, onGround: true };
    for (let i = 0; i < 60; i++) {
      c.vel.x = 4;
      stepBody(w2, c, 1 / 60);
    }
    expect(c.pos.y).toBeCloseTo(1, 5);
    expect(c.pos.x).toBeLessThan(1.71);
  });
  it('jumps about one block high', () => {
    const w = flat();
    const b = { pos: { x: 0.5, y: 1, z: 0.5 }, vel: { x: 0, y: 8.5, z: 0 }, onGround: true };
    let max = 0;
    for (let i = 0; i < 120; i++) {
      stepBody(w, b, 1 / 60);
      max = Math.max(max, b.pos.y);
    }
    expect(max).toBeGreaterThan(2.1);
    expect(max).toBeLessThan(2.6);
  });
  it('bumps its head on a ceiling and falls back instead of passing through', () => {
    const w = flat();
    for (let x = -3; x < 4; x++) for (let z = -3; z < 4; z++) w.set(x, 3, z, 82);
    const b = { pos: { x: 0.5, y: 1, z: 0.5 }, vel: { x: 0, y: 8.6, z: 0 }, onGround: true };
    let max = 0;
    for (let i = 0; i < 90; i++) {
      stepBody(w, b, 1 / 120);
      max = Math.max(max, b.pos.y);
      expect(collides(w, b.pos)).toBe(false);
    }
    expect(max).toBeLessThan(1.21);
    expect(b.pos.y).toBeCloseTo(1, 5);
  });
  it('finds a standing height', () => {
    const w = flat();
    for (let y = 1; y <= 5; y++) w.set(0, y, 0, 82);
    expect(standHeight(w, 0.5, 0.5)).toBe(6);
    expect(standHeight(w, 3.5, 3.5)).toBe(1);
  });
});

describe('raycast', () => {
  it('hits the first solid block and reports the face', () => {
    const w = flat();
    w.set(5, 1, 0, 82);
    const hit = raycastVoxels(w, { x: 0.5, y: 1.5, z: 0.5 }, { x: 1, y: 0, z: 0 }, 20);
    expect(hit).toMatchObject({ x: 5, y: 1, z: 0, normal: [-1, 0, 0] });
    expect(hit.dist).toBeCloseTo(4.5);
    expect(raycastVoxels(w, { x: 0.5, y: 1.5, z: 0.5 }, { x: -1, y: 0, z: 0 }, 5)).toBe(null);
  });
});
