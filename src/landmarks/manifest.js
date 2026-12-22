// 地标 manifest 的结构定义和规范校验。规范见 docs/landmark-spec.md。
import Ajv from 'ajv';
import { COLORS } from '../engine/palette.js';

export const MAX_MODEL_SIZE = 256;
export const MAX_FILE_BYTES = 1024 * 1024;

export const manifestSchema = {
  type: 'object',
  required: ['schoolId', 'landmarks'],
  properties: {
    schoolId: { type: 'string', pattern: '^[a-z0-9][a-z0-9-]*$' },
    osm: { type: 'string', pattern: '^(node|way|relation)/\\d+$' },
    spawn: {
      type: 'object',
      required: ['lat', 'lon', 'facing'],
      additionalProperties: false,
      properties: {
        lat: { type: 'number', minimum: -90, maximum: 90 },
        lon: { type: 'number', minimum: -180, maximum: 180 },
        facing: { type: 'number', minimum: 0, exclusiveMaximum: 360 },
      },
    },
    landmarks: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'name', 'file', 'lat', 'lon', 'heading'],
        additionalProperties: false,
        properties: {
          id: { type: 'string', pattern: '^[a-z0-9][a-z0-9-]*$' },
          name: { type: 'string', minLength: 1 },
          file: { type: 'string', pattern: '^[a-z0-9][a-z0-9_-]*\\.vox$' },
          lat: { type: 'number', minimum: -90, maximum: 90 },
          lon: { type: 'number', minimum: -180, maximum: 180 },
          heading: { type: 'number', minimum: 0, exclusiveMaximum: 360 },
          offset: {
            type: 'object',
            additionalProperties: false,
            properties: { east: { type: 'number' }, north: { type: 'number' }, up: { type: 'number' } },
          },
          clearOverlap: { type: 'number', minimum: 0, maximum: 1 },
          osmId: { type: 'string' },
          enabled: { type: 'boolean' },
        },
      },
    },
  },
};

let validator = null;

/** @returns {string[]} 错误列表（空 = 合规） */
export function validateManifest(manifest) {
  if (!validator) validator = new Ajv({ allErrors: true, strict: false }).compile(manifestSchema);
  const errors = validator(manifest) ? [] : validator.errors.map((e) => `${e.instancePath || '/'} ${e.message}`);
  const ids = new Set();
  for (const l of manifest?.landmarks || []) {
    if (ids.has(l.id)) errors.push(`地标 id 重复：${l.id}`);
    ids.add(l.id);
  }
  return errors;
}

/**
 * 按规范检查解析后的 .vox，返回警告（不阻止加载）。
 * @param {ReturnType<import('./vox.js').parseVox>} parsed
 * @param {ReturnType<import('./vox.js').mergeModels>} merged
 * @param {number} byteLength
 */
export function checkVoxSpec(parsed, merged, byteLength) {
  const warn = [];
  if (byteLength > MAX_FILE_BYTES) warn.push(`文件 ${(byteLength / 1024).toFixed(0)} KB，超过 1 MB 上限`);
  for (const m of parsed.models) {
    if (m.size.some((v) => v > MAX_MODEL_SIZE)) warn.push(`模型 ${m.name || '?'} 尺寸 ${m.size.join('×')} 超过 256`);
    if (m.rotated)
      warn.push(`模型 ${m.name || '?'} 在 MagicaVoxel 里被旋转过，加载器会忽略旋转；请用 manifest 的 heading 控制朝向`);
  }
  if (!parsed.palette) warn.push('文件里没有调色板（RGBA 块），请从 data/landmarks/template.vox 开始制作');
  else {
    const bad = [];
    const used = new Set();
    for (let i = 0; i < merged.voxels.length; i++) if (merged.voxels[i]) used.add(merged.voxels[i]);
    for (const c of used) {
      // RGBA 块里第 j 项是颜色编号 j+1
      const o = (c - 1) * 4;
      const d =
        Math.abs(parsed.palette[o] - COLORS[c * 3]) +
        Math.abs(parsed.palette[o + 1] - COLORS[c * 3 + 1]) +
        Math.abs(parsed.palette[o + 2] - COLORS[c * 3 + 2]);
      if (d > 6) bad.push(c);
    }
    if (bad.length)
      warn.push(
        `调色板和共享调色板不一致（编号 ${bad.slice(0, 8).join(', ')}${bad.length > 8 ? '…' : ''}），会按共享调色板显示`,
      );
  }
  // 最底层（z=0）必须是地面层
  let ground = 0;
  for (let i = 0; i < merged.W * merged.D; i++) if (merged.voxels[i]) ground++;
  if (!ground) warn.push('最底层（z=0）没有体素：规范要求 z=0 就是地面层');
  return warn;
}
