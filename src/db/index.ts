/**
 * 数据库初始化与访问入口。
 * - initDatabase()：打开连接、建表、构建各表仓储（启动时调用一次）
 * - repos.*：各业务表的仓储实例
 * - getDb()：底层连接（少数自定义聚合查询用，如概览统计、图谱）
 */
import crypto from 'node:crypto';
import { config } from '../config.js';
import { openDatabase, type Db } from './sqlite.js';
import { TABLES } from './schema.js';
import { Repo } from './repo.js';
import { log } from '../lib/logger.js';

export function genId(): string {
  return crypto.randomUUID();
}

export function nowISO(): string {
  return new Date().toISOString();
}

let _db: Db | null = null;

export function getDb(): Db {
  if (!_db) throw new Error('数据库尚未初始化');
  return _db;
}

/** 各表仓储（在 initDatabase 后可用）*/
export const repos = {
  users: null as unknown as Repo,
  ontologyProjects: null as unknown as Repo,
  uploadedFiles: null as unknown as Repo,
  prompts: null as unknown as Repo,
  modelConfigs: null as unknown as Repo,
  entities: null as unknown as Repo,
  logicRules: null as unknown as Repo,
  actions: null as unknown as Repo,
  relations: null as unknown as Repo,
  extractionTasks: null as unknown as Repo,
  rulesConfig: null as unknown as Repo,
};

export async function initDatabase(): Promise<void> {
  _db = await openDatabase(config.databaseFile);

  // 建表（幂等）
  for (const spec of Object.values(TABLES)) {
    _db.exec(spec.ddl);
  }

  // 构建仓储
  repos.users = new Repo(_db, TABLES.users);
  repos.ontologyProjects = new Repo(_db, TABLES.ontology_projects);
  repos.uploadedFiles = new Repo(_db, TABLES.uploaded_files);
  repos.prompts = new Repo(_db, TABLES.prompts);
  repos.modelConfigs = new Repo(_db, TABLES.model_configs);
  repos.entities = new Repo(_db, TABLES.entities);
  repos.logicRules = new Repo(_db, TABLES.logic_rules);
  repos.actions = new Repo(_db, TABLES.actions);
  repos.relations = new Repo(_db, TABLES.relations);
  repos.extractionTasks = new Repo(_db, TABLES.extraction_tasks);
  repos.rulesConfig = new Repo(_db, TABLES.rules_config);

  log.ok(`数据库就绪：${config.databaseFile}`);
}
