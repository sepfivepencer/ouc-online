import { describe, it, expect } from 'vitest';
import { roofShapeOf, parseColour, parseDirection, applyBuildingParts } from '../src/data/osmToCampus.js';
import { ridgeAxis } from '../src/engine/voxelize.js';

describe('roof tag rules', () => {
  it('maps roof:shape and falls back to building type', () => {
    expect(roofShapeOf({ 'roof:shape': 'half-hipped' })).toEqual({ shape: 'half_hipped', estimated: false });
    expect(roofShapeOf({ building: 'house' })).toEqual({ shape: 'gabled', estimated: true });
    expect(roofShapeOf({ building: 'university' })).toBeNull();
  });
  it('parses colours and directions', () => {
    expect(parseColour('Gold')).toBe('#c9a227');
    expect(parseColour('#abc')).toBe('#aabbcc');
    expect(parseColour('nonsense')).toBeNull();
    expect(parseDirection('NE')).toBe(45);
    expect(parseDirection('-90')).toBe(270);
  });
  it('turns the ridge with roof:direction', () => {
    expect(ridgeAxis({}, 20, 10)).toBe(true);
    expect(ridgeAxis({ roofDirection: 90 }, 20, 10)).toBe(false);
    expect(ridgeAxis({ roofAcross: true }, 20, 10)).toBe(false);
  });
  it('replaces an outline by its building:part pieces', () => {
    const sq = (x, z, s) => [
      [x, z],
      [x + s, z],
      [x + s, z + s],
      [x, z + s],
    ];
    const campus = {
      buildings: [
        { id: 'w/1', kind: 'teaching', name: '主楼', footprint: sq(0, 0, 30) },
        { id: 'w/2', kind: 'other', part: true, footprint: sq(0, 0, 30) },
        { id: 'w/3', kind: 'other', part: true, footprint: sq(10, 10, 10) },
        { id: 'w/4', kind: 'other', footprint: sq(100, 100, 10) },
      ],
    };
    applyBuildingParts(campus);
    expect(campus.buildings.map((b) => b.id)).toEqual(['w/2', 'w/3', 'w/4']);
    expect(campus.buildings[0]).toMatchObject({ kind: 'teaching', name: '主楼' });
  });
});
