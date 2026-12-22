import { beforeEach, describe, expect, it } from 'vitest';
import { DELAY, SEND_MS, createCrowd, createTrack, fromWire, toWire } from '../src/app/crowd.js';
import { PRESETS, encodeAvatar } from '../src/app/character/avatar.js';

const pose = (x, z = 0, more) => ({ x, y: 1, z, yaw: 0, air: false, sliding: false, ...more });

describe('the short form of a position', () => {
  it('comes back within about a centimetre', () => {
    const place = { lat: 35.8833337, lon: 120.0123456, facing: 271.6 };
    const at = toWire(place, pose(0, 0, { y: 3.456, air: true, sliding: true }));
    expect(at.every(Number.isInteger)).toBe(true);
    const back = fromWire(at);
    expect(back.place.lat).toBeCloseTo(place.lat, 6);
    expect(back.place.lon).toBeCloseTo(place.lon, 6);
    expect(back).toMatchObject({ y: 3.46, air: true, sliding: true, place: { facing: 272 } });
    expect(toWire({ ...place, facing: 359.8 }, pose(0))[3]).toBe(0);
  });
});

describe('a track', () => {
  it('moves smoothly between reports', () => {
    const track = createTrack(pose(0), 0);
    track.push(pose(1), 250);
    track.push(pose(2), 500);
    const at = (t) => track.at(t + DELAY);
    expect(at(0)).toMatchObject({ x: 0 });
    expect(at(125).x).toBeCloseTo(0.5);
    expect(at(125).speed).toBeCloseTo(4);
    expect(at(375).x).toBeCloseTo(1.5);
    expect(at(900)).toMatchObject({ x: 2, speed: 0 });
  });
  it('does not drift slowly after someone stood still', () => {
    const track = createTrack(pose(0), 0);
    track.push(pose(1), 10_000);
    expect(track.at(5000 + DELAY).x).toBe(0);
    expect(track.at(10_000 - SEND_MS + DELAY).x).toBe(0);
    expect(track.at(10_000 - SEND_MS / 2 + DELAY).x).toBeCloseTo(0.5);
  });
  it('jumps when someone teleports, and turns the short way', () => {
    const track = createTrack(pose(0), 0);
    track.push(pose(500), 250);
    expect(track.at(250)).toMatchObject({ x: 500, speed: 0 });
    const turning = createTrack(pose(0, 0, { yaw: 3 }), 0);
    turning.push(pose(0, 0, { yaw: -3 }), 250);
    expect(Math.abs(turning.at(125 + DELAY).yaw)).toBeGreaterThan(3);
  });
  it('does not pile up while nobody is looking', () => {
    const track = createTrack(pose(0), 0);
    for (let i = 1; i < 1000; i++) track.push(pose(i / 100), i * 250);
    expect(track.at(1000 * 250 + DELAY).x).toBeCloseTo(9.99);
  });
});

describe('the crowd', () => {
  const avatar = encodeAvatar(PRESETS[1]);
  const at = [1, 0, 0, 0, 0];
  const lan = { key: 'k1', id: 'lan', name: '小蓝', avatar, at };
  let crowd;
  const names = () => [...crowd.people.values()].map((p) => p.name);
  beforeEach(() => {
    crowd = createCrowd(([x, z]) => pose(x, z));
    crowd.receive({ type: 'hello', me: { id: 'me' }, key: 'k0', others: [lan] }, 0);
  });

  it('follows who comes, goes and changes looks', () => {
    crowd.receive({ type: 'appear', ...lan, key: 'k2', id: 'zhou', name: '小舟' }, 0);
    expect(names()).toEqual(['小蓝', '小舟']);
    const before = crowd.people.get('k1');
    crowd.receive({ type: 'appear', ...lan, avatar: encodeAvatar(PRESETS[2]) }, 0);
    expect(crowd.people.get('k1')).not.toBe(before);
    expect(crowd.people.get('k1').track).toBe(before.track); // 换衣服时不会跳一下
    crowd.receive({ type: 'left', key: 'k1' }, 0);
    expect(names()).toEqual(['小舟']);
    crowd.receive({ type: 'lost' }, 0);
    expect(names()).toEqual([]);
  });
  it('hides people inside buildings until they come out', () => {
    crowd.receive({ type: 'move', key: 'k1', at: null }, 0);
    expect(crowd.people.get('k1').track).toBeNull();
    crowd.receive({ type: 'move', key: 'k1', at: [9, 0, 0, 0, 0] }, 1000);
    expect(crowd.people.get('k1').track.at(1000).x).toBe(9);
  });
  it('leaves out my own other pages, broken looks and unknown people', () => {
    crowd.receive({ type: 'appear', ...lan, key: 'k3', id: 'me' }, 0);
    crowd.receive({ type: 'appear', ...lan, key: 'k4', avatar: '???' }, 0);
    crowd.receive({ type: 'move', key: 'k9', at }, 0);
    expect(names()).toEqual(['小蓝']);
  });
  it('is empty with an older room that knows nothing about positions', () => {
    crowd.receive({ type: 'hello', me: null }, 0);
    expect(names()).toEqual([]);
  });
});
