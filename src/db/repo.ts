/**
 * 通用仓储（Repository）。
 * 把"增删改查 + JSON 列序列化 + 时间戳维护"收敛到一处，
 * 让各业务路由保持简洁。对应原版分散在各 router 里的 SQLAlchemy 查询。
 */
import type { Db } from './sqlite.js';
import type { TableSpec } from './schema.js';

type Row = Record<string, unknown>;

function buildWhere(where: Row): { clause: string; values: unknown[] } {
  const keys = Object.keys(where);
  if (keys.length === 0) return { clause: '', values: [] };
  const clause = 'WHERE ' + keys.map((k) => `${k} = ?`).join(' AND ');
  return { clause, values: keys.map((k) => where[k]) };
}

function dropUndefined(obj: Row): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

export class Repo<T extends Row = Row> {
  constructor(
    private db: Db,
    private spec: TableSpec,
  ) {}

  /** DB 行 → 业务对象（解析 JSON 列、还原布尔列）*/
  private decode(row?: Row): T | null {
    if (!row) return null;
    const out: Row = { ...row };
    for (const f of this.spec.jsonFields) {
      if (typeof out[f] === 'string') {
        try {
          out[f] = JSON.parse(out[f] as string);
        } catch {
          out[f] = null;
        }
      }
    }
    for (const f of this.spec.boolFields ?? []) {
      if (out[f] !== null && out[f] !== undefined) out[f] = Boolean(out[f]);
    }
    return out as T;
  }

  /** 业务对象 → DB 可写值（序列化 JSON 列）*/
  private encode(obj: Row): Row {
    const out: Row = { ...obj };
    for (const f of this.spec.jsonFields) {
      if (f in out && typeof out[f] !== 'string') {
        out[f] = JSON.stringify(out[f] ?? null);
      }
    }
    return out;
  }

  findById(id: string): T | null {
    const row = this.db.prepare(`SELECT * FROM ${this.spec.name} WHERE id = ?`).get(id);
    return this.decode(row);
  }

  findOne(where: Row): T | null {
    const { clause, values } = buildWhere(where);
    const row = this.db.prepare(`SELECT * FROM ${this.spec.name} ${clause} LIMIT 1`).get(...values);
    return this.decode(row);
  }

  findAll(where: Row = {}, opts: { orderBy?: string; limit?: number; offset?: number } = {}): T[] {
    const { clause, values } = buildWhere(where);
    let sql = `SELECT * FROM ${this.spec.name} ${clause}`;
    if (opts.orderBy) sql += ` ORDER BY ${opts.orderBy}`;
    if (opts.limit != null) sql += ` LIMIT ${Number(opts.limit)}`;
    if (opts.offset != null) sql += ` OFFSET ${Number(opts.offset)}`;
    return this.db
      .prepare(sql)
      .all(...values)
      .map((r) => this.decode(r) as T);
  }

  count(where: Row = {}): number {
    const { clause, values } = buildWhere(where);
    const row = this.db.prepare(`SELECT COUNT(*) AS n FROM ${this.spec.name} ${clause}`).get(...values);
    return Number(row?.n ?? 0);
  }

  insert(obj: Row): T {
    const record = this.encode(dropUndefined(obj));
    const now = new Date().toISOString();
    if (this.spec.createdAt && record.created_at == null) record.created_at = now;
    if (this.spec.updatedAt && record.updated_at == null) record.updated_at = now;
    const cols = Object.keys(record);
    const placeholders = cols.map(() => '?').join(', ');
    this.db
      .prepare(`INSERT INTO ${this.spec.name} (${cols.join(', ')}) VALUES (${placeholders})`)
      .run(...cols.map((c) => record[c]));
    return this.findById(String(record.id)) as T;
  }

  update(id: string, patch: Row): T | null {
    const record = this.encode(dropUndefined(patch));
    delete record.id;
    if (this.spec.updatedAt) record.updated_at = new Date().toISOString();
    const cols = Object.keys(record);
    if (cols.length === 0) return this.findById(id);
    const setClause = cols.map((c) => `${c} = ?`).join(', ');
    this.db
      .prepare(`UPDATE ${this.spec.name} SET ${setClause} WHERE id = ?`)
      .run(...cols.map((c) => record[c]), id);
    return this.findById(id);
  }

  delete(id: string): boolean {
    return this.db.prepare(`DELETE FROM ${this.spec.name} WHERE id = ?`).run(id).changes > 0;
  }

  deleteWhere(where: Row): number {
    const { clause, values } = buildWhere(where);
    return this.db.prepare(`DELETE FROM ${this.spec.name} ${clause}`).run(...values).changes;
  }
}
