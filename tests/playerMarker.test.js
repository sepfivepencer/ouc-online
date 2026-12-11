import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { arrowShape, markerSize, createPlayerMarker } from '../src/app/playerMarker.js';

describe('鸟瞰位置标识', () => {
  it('箭头尖端朝 +z（与角色 yaw = 0 一致）', () => {
    const g = new THREE.ShapeGeometry(arrowShape()).rotateX(Math.PI / 2);
    g.computeBoundingBox();
    expect(g.boundingBox.max.z).toBeCloseTo(1.6);
    expect(Math.abs(g.boundingBox.max.z)).toBeGreaterThan(Math.abs(g.boundingBox.min.z));
  });
  it('尺寸随镜头距离变大，近处有下限', () => {
    expect(markerSize(0)).toBeGreaterThan(0);
    expect(markerSize(400)).toBeGreaterThan(markerSize(100));
  });
  it('默认隐藏；显示后跟随角色并朝向角色方向', () => {
    const scene = new THREE.Scene();
    const m = createPlayerMarker(scene);
    expect(m.visible).toBe(false);
    m.setVisible(true);
    const cam = new THREE.PerspectiveCamera();
    cam.position.set(80, 140, 140);
    m.update(0.016, new THREE.Vector3(10, 2, 5), 1.2, cam);
    expect(m.object.position.toArray()).toEqual([10, 2, 5]);
    m.dispose();
    expect(scene.children.includes(m.object)).toBe(false);
  });
});
