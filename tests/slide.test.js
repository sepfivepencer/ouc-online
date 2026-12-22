import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { createSlide, SLIDE } from '../src/app/slide.js';
import { SPEED } from '../src/app/player.js';
import { createCharacter, animateCharacter } from '../src/app/character/model.js';
import { PRESETS } from '../src/app/character/avatar.js';

const dt = 1 / 60;

describe('slide', () => {
  it('only starts from a run, indoors or outdoors', () => {
    expect(createSlide().start(SPEED.walk, 0)).toBe(false);
    expect(createSlide().start(SPEED.sprintIndoor, 0)).toBe(true);
    expect(createSlide().start(SPEED.sprint, 0)).toBe(true);
  });
  it('starts faster than the run, slows down all the way and covers about 10 m', () => {
    const s = createSlide();
    s.start(SPEED.sprint, 0);
    let last = Infinity,
      dist = 0,
      first = 0;
    while (s.active) {
      const v = s.update(dt);
      first ||= v;
      expect(v).toBeLessThanOrEqual(last);
      last = v;
      dist += v * dt;
    }
    expect(first).toBeGreaterThan(SPEED.sprint);
    expect(last).toBe(SLIDE.end);
    expect(dist).toBeGreaterThan(9);
    expect(dist).toBeLessThan(13);
  });
  it('steers only a little and has a cooldown', () => {
    const s = createSlide();
    s.start(14, 0);
    for (let i = 0; i < 30; i++) s.update(dt, Math.PI / 2);
    expect(s.dir).toBeCloseTo(SLIDE.steer * 0.5, 1);
    s.stop();
    expect(s.start(14, 0)).toBe(false);
    for (let i = 0; i < 25; i++) s.update(dt);
    expect(s.start(14, 0)).toBe(true);
  });
});

describe('slide pose', () => {
  it.each(PRESETS.map((p) => [p.name, p]))(
    '%s goes low without sinking into the ground, then stands up again',
    (_, avatar) => {
      const ch = createCharacter(avatar),
        v = new THREE.Vector3();
      let time = 0;
      const run = (sec, state) => {
        for (let i = 0; i < sec * 60; i++) {
          time += dt;
          animateCharacter(ch, { speed: 14, onGround: true, time, ...state }, dt);
        }
      };
      const bounds = () => {
        let min = Infinity,
          max = -Infinity;
        ch.root.updateMatrixWorld(true);
        ch.root.traverse((o) => {
          if (!o.isMesh) return;
          for (let i = 0; i < o.geometry.attributes.position.count; i += 3) {
            o.getVertexPosition(i, v).applyMatrix4(o.matrixWorld);
            min = Math.min(min, v.y);
            max = Math.max(max, v.y);
          }
        });
        return [min, max];
      };
      run(1, {});
      run(0.6, { sliding: true });
      const [min, max] = bounds();
      expect(min).toBeGreaterThan(-0.06);
      expect(min).toBeLessThan(0.06);
      expect(max).toBeLessThan(1.5);
      run(1, { speed: 0 });
      expect(ch.joints.hips.position.y).toBeGreaterThan(0.72);
    },
  );
});
