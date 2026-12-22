import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CHOICES,
  COLORS,
  PRESETS,
  decodeAvatar,
  encodeAvatar,
  normalizeAvatar,
  randomAvatar,
} from '../src/app/character/avatar.js';
import { buildShareUrl, clearShareLink, readShareLink } from '../src/app/shareLink.js';
import { guestSpot, meetingPoint } from '../src/app/guest.js';
import { toPlace, toWorld } from '../src/app/spawn.js';
import { lookupSchool } from '../src/data/nominatim.js';
import { collides } from '../src/engine/physics.js';
import { idx } from '../src/engine/palette.js';
import { World } from '../src/engine/world.js';

afterEach(() => vi.unstubAllGlobals());

describe('avatar code', () => {
  it('round-trips every preset, option and colour in 10 characters', () => {
    const avatars = [...PRESETS, ...Array.from({ length: 200 }, () => randomAvatar())];
    for (const [k, list] of Object.entries(CHOICES)) for (const [v] of list) avatars.push({ ...PRESETS[0], [k]: v });
    for (const [k, list] of Object.entries(COLORS)) for (const v of list) avatars.push({ ...PRESETS[0], [k]: v });
    for (const a of avatars) {
      const code = encodeAvatar(a);
      expect(code).toMatch(/^[\w-]{10}$/);
      expect(decodeAvatar(code)).toEqual(normalizeAvatar(a));
    }
  });
  it('keeps old links working', () => {
    // 这个链接已经发出去了。改了选项的顺序或字段的位数，这里就会失败：要改回代码，不要改期望值
    expect(decodeAvatar('QAEAAIICHX')).toEqual({
      skin: '#ffcfae',
      hair: 'bob',
      hairColor: '#6b412a',
      eyeColor: '#4a2f22',
      brows: 'soft',
      mouth: 'smile',
      blush: true,
      lashes: true,
      top: 'hoodie',
      topColor: '#e79ab4',
      bottom: 'skirt',
      bottomColor: '#f4f4f0',
      shoeColor: '#e79ab4',
      hat: 'none',
      hatColor: '#d8463f',
      glasses: 'none',
      bag: 'none',
      bagColor: '#f0bd3f',
    });
  });
  it('rejects broken codes and replaces unknown options', () => {
    for (const bad of [null, undefined, '', 'short', 'AAAAAAAAAA0', 'AAAA AAAA!']) expect(decodeAvatar(bad)).toBeNull();
    expect(decodeAvatar('__________')).toEqual(normalizeAvatar({ blush: true, lashes: true }));
  });
});

describe('share link', () => {
  const what = { schoolId: 'ouc-west', avatar: PRESETS[2], place: { lat: 35.861234, lon: -120.045678, facing: 359.7 } };

  it('puts everything in the address and reads it back', () => {
    const url = buildShareUrl(what, 'https://gtaschool.tech/?style=voxel#x');
    expect(url).toMatch(/^https:\/\/gtaschool\.tech\/\?s=ouc-west&a=[\w-]{10}&p=35\.86123_-120\.04568_0$/);
    expect(readShareLink(new URL(url).search)).toEqual({
      schoolId: 'ouc-west',
      avatar: normalizeAvatar(PRESETS[2]),
      place: { lat: 35.86123, lon: -120.04568, facing: 0 },
    });
  });
  it('ignores what it cannot read', () => {
    expect(readShareLink('')).toBeNull();
    expect(readShareLink('?style=voxel')).toBeNull();
    expect(readShareLink('?s=../../etc&a=AAAAAAAAAA')).toBeNull();
    expect(readShareLink('?s=r7469216&a=%3Cimg%3E&p=1,2')).toEqual({ schoolId: 'r7469216', avatar: null, place: null });
  });
  it('cleans the address but keeps other settings', () => {
    const replaceState = vi.fn();
    vi.stubGlobal('history', { replaceState });
    vi.stubGlobal('location', { href: 'https://gtaschool.tech/?style=voxel' });
    clearShareLink();
    expect(replaceState).not.toHaveBeenCalled();
    vi.stubGlobal('location', { href: 'https://gtaschool.tech/?s=ouc-west&a=AAAAAAAAAA&p=1.0_2.0_3&style=voxel' });
    clearShareLink();
    expect(String(replaceState.mock.calls[0][2])).toBe('https://gtaschool.tech/?style=voxel');
  });
});

describe('where the guest stands', () => {
  const grass = idx('grass'),
    brick = idx('brick');
  const world = new World();
  for (let z = -40; z < 40; z++) for (let x = -40; x < 40; x++) world.set(x, 0, z, grass);
  for (let z = 10; z < 16; z++) for (let x = -3; x < 3; x++) for (let y = 1; y < 8; y++) world.set(x, y, z, brick);
  const view = {
    world,
    campus: { origin: { lat: 35.86, lon: 120.04 } },
    config: { voxelSize: 1 },
    result: { bounds: { x0: -40, x1: 40, z0: -40, z1: 40 }, landmarks: [] },
  };
  const free = ({ x, z }) => !collides(world, { x, y: 1, z });

  it('converts between world position and latitude, longitude, facing', () => {
    const back = toWorld(view, toPlace(view, { x: 12.5, z: -30, yaw: 2 }));
    expect(back.x).toBeCloseTo(12.5, 6);
    expect(back.z).toBeCloseTo(-30, 6);
    expect(Math.cos(back.yaw - 2)).toBeCloseTo(1, 9);
  });
  it('stands where the friend stood', () => {
    const spot = guestSpot(view, toPlace(view, { x: -20.5, z: 5.5, yaw: 1 }));
    expect(spot.x).toBeCloseTo(-20.5, 6);
    expect(spot.z).toBeCloseTo(5.5, 6);
  });
  it('moves out of walls and back onto the campus', () => {
    expect(free(guestSpot(view, toPlace(view, { x: 0, z: 13, yaw: 0 })))).toBe(true);
    for (const place of [null, { lat: 0, lon: 0, facing: 0 }]) {
      const s = guestSpot(view, place);
      expect(Math.hypot(s.x, s.z)).toBeLessThan(5);
    }
  });
  it('puts the visitor in front of the guest, face to face, never inside a wall', () => {
    for (const guest of [
      { x: 0, z: 0, yaw: 0 },
      { x: 0, z: 9.2, yaw: 0 },
      { x: 3.6, z: 13, yaw: -Math.PI / 2 },
    ]) {
      const me = meetingPoint(world, guest);
      expect(free(me)).toBe(true);
      const d = Math.hypot(guest.x - me.x, guest.z - me.z);
      expect(d).toBeCloseTo(3, 5);
      expect(Math.sin(me.yaw) * (guest.x - me.x) + Math.cos(me.yaw) * (guest.z - me.z)).toBeCloseTo(d, 5);
    }
  });
});

describe('lookupSchool', () => {
  it('finds common schools offline by number', async () => {
    const fetchImpl = vi.fn();
    expect(await lookupSchool('r10717504', { fetchImpl })).toMatchObject({
      id: 'r10717504',
      name: '武汉大学',
      bbox: { south: expect.any(Number) },
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it('asks Nominatim for the others and gives null when there is none', async () => {
    const urls = [];
    const answer = (rows) => async (url) => {
      urls.push(new URL(url));
      return new Response(JSON.stringify(rows));
    };
    const row = {
      osm_type: 'way',
      osm_id: 5,
      lat: '1',
      lon: '2',
      type: 'school',
      name: '某中学',
      display_name: '某中学',
      boundingbox: ['0', '1', '1', '2'],
    };
    expect(await lookupSchool('w5', { fetchImpl: answer([row]) })).toMatchObject({ id: 'w5', name: '某中学' });
    expect(urls[0].searchParams.get('osm_ids')).toBe('W5');
    expect(await lookupSchool('w6', { fetchImpl: answer([]) })).toBeNull();
    expect(await lookupSchool('not-a-number')).toBeNull();
  });
});
