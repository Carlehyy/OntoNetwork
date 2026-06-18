/**
 * ════════════════════════════════════════════════════════════════════════
 *  SQLite 适配层 —— 屏蔽底层驱动差异
 * ════════════════════════════════════════════════════════════════════════
 *
 *  优先级（自动降级，无需用户干预）：
 *    1. node:sqlite —— Node.js 22.5+ 内置，零安装、零编译、跨平台（首选）
 *    2. better-sqlite3 —— 若你手动安装了它，作为备用驱动
 *
 *  两者都不可用时，会给出**友好且可操作**的中文提示，而不是抛一堆堆栈。
 *
 *  统一暴露的接口（与 better-sqlite3 同形，便于互换）：
 *    db.exec(sql)              执行无返回的 SQL
 *    db.prepare(sql).run(...)  执行写操作，返回 { changes }
 *    db.prepare(sql).get(...)  取一行
 *    db.prepare(sql).all(...)  取多行
 */
import { log } from '../lib/logger.js';

export interface Statement {
  run(...params: unknown[]): { changes: number };
  get(...params: unknown[]): Record<string, unknown> | undefined;
  all(...params: unknown[]): Record<string, unknown>[];
}

export interface Db {
  exec(sql: string): void;
  prepare(sql: string): Statement;
  close(): void;
  driver: string;
}

/**
 * 规范化参数：node:sqlite 只接受 null/number/bigint/string/Uint8Array，
 * 因此把 undefined→null、boolean→0/1，让上层可以自由传布尔/可选值。
 */
function normalizeParams(params: unknown[]): unknown[] {
  return params.map((p) => {
    if (p === undefined || p === null) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    return p;
  });
}

/** 用 Node 内置 node:sqlite 打开数据库 */
async function openWithNodeSqlite(file: string): Promise<Db> {
  const { DatabaseSync } = await import('node:sqlite');
  const raw = new DatabaseSync(file);
  return {
    driver: 'node:sqlite (内置)',
    exec: (sql) => raw.exec(sql),
    prepare: (sql) => {
      const st = raw.prepare(sql);
      return {
        run: (...p) => {
          const r = st.run(...(normalizeParams(p) as never[]));
          return { changes: Number(r.changes ?? 0) };
        },
        get: (...p) => st.get(...(normalizeParams(p) as never[])) as Record<string, unknown> | undefined,
        all: (...p) => st.all(...(normalizeParams(p) as never[])) as Record<string, unknown>[],
      };
    },
    close: () => raw.close(),
  };
}

/** 用 better-sqlite3 打开数据库（仅当已安装时；未安装时类型与运行时都安全降级）*/
interface RawBetterStmt {
  run(...p: unknown[]): { changes: number | bigint };
  get(...p: unknown[]): unknown;
  all(...p: unknown[]): unknown[];
}
interface RawBetterDb {
  exec(sql: string): void;
  prepare(sql: string): RawBetterStmt;
  close(): void;
}
async function openWithBetterSqlite(file: string): Promise<Db> {
  // 用变量做 specifier，避免在未安装该可选依赖时产生编译期类型错误
  const moduleName = 'better-sqlite3';
  const mod = (await import(moduleName)) as { default: new (f: string) => RawBetterDb };
  const Database = mod.default;
  const raw = new Database(file);
  return {
    driver: 'better-sqlite3',
    exec: (sql) => raw.exec(sql),
    prepare: (sql) => {
      const st = raw.prepare(sql);
      return {
        run: (...p) => {
          const r = st.run(...normalizeParams(p));
          return { changes: Number(r.changes ?? 0) };
        },
        get: (...p) => st.get(...normalizeParams(p)) as Record<string, unknown> | undefined,
        all: (...p) => st.all(...normalizeParams(p)) as Record<string, unknown>[],
      };
    },
    close: () => raw.close(),
  };
}

/**
 * 打开数据库连接，自动选择可用驱动。
 * @throws 友好的错误信息（当没有任何可用驱动时）
 */
export async function openDatabase(file: string): Promise<Db> {
  // 尝试内置驱动
  try {
    const db = await openWithNodeSqlite(file);
    log.ok(`数据库驱动：${db.driver}`);
    return db;
  } catch (e) {
    const nodeSqliteErr = e instanceof Error ? e.message : String(e);
    // 内置驱动不可用，尝试 better-sqlite3
    try {
      const db = await openWithBetterSqlite(file);
      log.ok(`数据库驱动：${db.driver}（备用）`);
      return db;
    } catch {
      // 两者都失败 —— 给出可操作的提示
      const [major, minor] = process.versions.node.split('.').map(Number);
      const tooOld = major < 22 || (major === 22 && minor < 5);
      const lines = [
        '无法初始化数据库：没有可用的 SQLite 驱动。',
        '',
        tooOld
          ? `  • 你的 Node.js 版本是 ${process.versions.node}，内置 SQLite 需要 Node ≥ 22.5。`
          : `  • 内置 node:sqlite 不可用：${nodeSqliteErr}`,
        '',
        '  解决办法（任选其一）：',
        '    1) 升级 Node.js 到 22.5 或更高版本（推荐，零额外依赖）：https://nodejs.org',
        '    2) 安装备用驱动：  npm install better-sqlite3',
        '',
      ];
      throw new Error(lines.join('\n'));
    }
  }
}
