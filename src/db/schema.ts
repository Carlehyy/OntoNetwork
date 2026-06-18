/**
 * ════════════════════════════════════════════════════════════════════════
 *  数据库表结构（单一来源）
 * ════════════════════════════════════════════════════════════════════════
 *
 *  对应原版 app/models/*.py 的 SQLAlchemy 模型。
 *  这里集中定义所有表的建表语句与元信息，应用启动时自动建表
 *  （相当于原版的 Base.metadata.create_all，无需独立的迁移工具）。
 *
 *  约定：
 *    - 主键 id 一律为 TEXT（UUID）
 *    - 布尔值用 INTEGER 存（0/1）
 *    - 时间戳用 TEXT 存（ISO 8601 字符串）
 *    - jsonFields 列在读写时自动 JSON 序列化/反序列化
 */

export interface TableSpec {
  name: string;
  ddl: string;
  /** 需要 JSON 序列化的列 */
  jsonFields: string[];
  /** 存为 0/1、读出时还原为布尔的列 */
  boolFields?: string[];
  /** 插入时是否自动写入 created_at */
  createdAt: boolean;
  /** 插入/更新时是否自动维护 updated_at */
  updatedAt: boolean;
}

export const TABLES: Record<string, TableSpec> = {
  users: {
    name: 'users',
    jsonFields: [],
    boolFields: ['is_active'],
    createdAt: true,
    updatedAt: true,
    ddl: `CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'viewer',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT,
      updated_at TEXT
    )`,
  },

  ontology_projects: {
    name: 'ontology_projects',
    jsonFields: [],
    createdAt: true,
    updatedAt: true,
    ddl: `CREATE TABLE IF NOT EXISTS ontology_projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      domain TEXT NOT NULL,
      description TEXT,
      version TEXT NOT NULL DEFAULT 'v0.1',
      status TEXT NOT NULL DEFAULT 'draft',
      created_by TEXT NOT NULL,
      created_at TEXT,
      updated_at TEXT
    )`,
  },

  uploaded_files: {
    name: 'uploaded_files',
    jsonFields: [],
    createdAt: true,
    updatedAt: false,
    ddl: `CREATE TABLE IF NOT EXISTS uploaded_files (
      id TEXT PRIMARY KEY,
      ontology_id TEXT NOT NULL,
      filename TEXT NOT NULL,
      file_path TEXT NOT NULL,
      file_size INTEGER NOT NULL DEFAULT 0,
      mime_type TEXT,
      converted_md TEXT,
      created_at TEXT
    )`,
  },

  prompts: {
    name: 'prompts',
    jsonFields: [],
    createdAt: true,
    updatedAt: true,
    ddl: `CREATE TABLE IF NOT EXISTS prompts (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      domain TEXT NOT NULL,
      content TEXT NOT NULL,
      version TEXT NOT NULL DEFAULT 'v1.0',
      created_by TEXT NOT NULL,
      created_at TEXT,
      updated_at TEXT
    )`,
  },

  model_configs: {
    name: 'model_configs',
    jsonFields: ['models'],
    createdAt: true,
    updatedAt: true,
    ddl: `CREATE TABLE IF NOT EXISTS model_configs (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      api_base TEXT,
      api_key_encrypted TEXT,
      provider TEXT NOT NULL,
      models TEXT DEFAULT '[]',
      created_by TEXT NOT NULL,
      created_at TEXT,
      updated_at TEXT
    )`,
  },

  entities: {
    name: 'entities',
    jsonFields: ['properties'],
    createdAt: true,
    updatedAt: true,
    ddl: `CREATE TABLE IF NOT EXISTS entities (
      id TEXT PRIMARY KEY,
      ontology_id TEXT NOT NULL,
      name_cn TEXT NOT NULL,
      name_en TEXT,
      type TEXT,
      description TEXT,
      properties TEXT DEFAULT '{}',
      confidence REAL NOT NULL DEFAULT 1.0,
      version TEXT NOT NULL DEFAULT 'v0.1',
      created_at TEXT,
      updated_at TEXT
    )`,
  },

  logic_rules: {
    name: 'logic_rules',
    jsonFields: ['linked_entities'],
    createdAt: true,
    updatedAt: true,
    ddl: `CREATE TABLE IF NOT EXISTS logic_rules (
      id TEXT PRIMARY KEY,
      ontology_id TEXT NOT NULL,
      name_cn TEXT NOT NULL,
      name_en TEXT,
      description TEXT,
      formula TEXT,
      confidence REAL NOT NULL DEFAULT 1.0,
      version TEXT NOT NULL DEFAULT 'v0.1',
      linked_entities TEXT DEFAULT '[]',
      created_at TEXT,
      updated_at TEXT
    )`,
  },

  actions: {
    name: 'actions',
    jsonFields: ['linked_entities', 'linked_logic_ids'],
    createdAt: true,
    updatedAt: true,
    ddl: `CREATE TABLE IF NOT EXISTS actions (
      id TEXT PRIMARY KEY,
      ontology_id TEXT NOT NULL,
      name_cn TEXT NOT NULL,
      name_en TEXT,
      description TEXT,
      execution_rule TEXT,
      function_code TEXT,
      linked_entities TEXT DEFAULT '[]',
      linked_logic_ids TEXT DEFAULT '[]',
      confidence REAL NOT NULL DEFAULT 1.0,
      version TEXT NOT NULL DEFAULT 'v0.1',
      created_at TEXT,
      updated_at TEXT
    )`,
  },

  relations: {
    name: 'relations',
    jsonFields: ['properties'],
    createdAt: true,
    updatedAt: false,
    ddl: `CREATE TABLE IF NOT EXISTS relations (
      id TEXT PRIMARY KEY,
      ontology_id TEXT NOT NULL,
      source_entity TEXT NOT NULL,
      target_entity TEXT NOT NULL,
      type TEXT NOT NULL,
      properties TEXT DEFAULT '{}',
      confidence REAL NOT NULL DEFAULT 1.0,
      created_at TEXT
    )`,
  },

  extraction_tasks: {
    name: 'extraction_tasks',
    jsonFields: ['parameters', 'progress', 'validation_report'],
    createdAt: true,
    updatedAt: true,
    ddl: `CREATE TABLE IF NOT EXISTS extraction_tasks (
      id TEXT PRIMARY KEY,
      ontology_id TEXT NOT NULL,
      prompt_id TEXT,
      model_id TEXT,
      status TEXT NOT NULL DEFAULT 'queued',
      parameters TEXT DEFAULT '{}',
      progress TEXT DEFAULT '{}',
      error TEXT,
      validation_report TEXT,
      created_at TEXT,
      updated_at TEXT
    )`,
  },

  rules_config: {
    name: 'rules_config',
    jsonFields: [],
    boolFields: ['editable'],
    createdAt: true,
    updatedAt: true,
    ddl: `CREATE TABLE IF NOT EXISTS rules_config (
      id TEXT PRIMARY KEY,
      rule_key TEXT UNIQUE NOT NULL,
      rule_value TEXT NOT NULL,
      rule_label_cn TEXT NOT NULL,
      rule_label_en TEXT NOT NULL,
      editable INTEGER NOT NULL DEFAULT 1,
      created_at TEXT,
      updated_at TEXT
    )`,
  },
};
