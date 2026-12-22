import { readFileSync, readdirSync } from 'node:fs';

// Vite 还不认识 node:sqlite 这个内置模块，直接 import 会报错
const { DatabaseSync } = process.getBuiltinModule('node:sqlite');

/** 用 Node 自带的 SQLite 冒充 D1：SQL 是真的在跑，表也是用真正的迁移文件建的 */
export function memoryD1() {
  const sqlite = new DatabaseSync(':memory:');
  const dir = new URL('../../api/migrations/', import.meta.url);
  for (const file of readdirSync(dir).sort()) sqlite.exec(readFileSync(new URL(file, dir), 'utf8'));
  const prepare = (sql, args = []) => ({
    bind: (...values) => prepare(sql, values),
    first: async () => sqlite.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
    run: async () => sqlite.prepare(sql).run(...args),
  });
  return {
    sqlite,
    prepare,
    async batch(list) {
      sqlite.exec('BEGIN');
      try {
        for (const s of list) await s.run();
        sqlite.exec('COMMIT');
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
    count: (table) => sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get().n,
  };
}
