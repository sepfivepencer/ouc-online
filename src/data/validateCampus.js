import Ajv from 'ajv';
import { campusSchema } from './campusSchema.js';

let validator = null;

/** 校验 campus.json；返回 { ok, errors }，errors 是可读的字符串列表 */
export function validateCampus(campus) {
  if (!validator) validator = new Ajv({ allErrors: true, strict: false }).compile(campusSchema);
  const ok = validator(campus);
  const errors = ok ? [] : validator.errors.slice(0, 20).map((e) => `${e.instancePath || '/'} ${e.message}`);
  return { ok, errors };
}
