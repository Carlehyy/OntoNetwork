/**
 * ════════════════════════════════════════════════════════════════════════
 *  OntoPrompt —— 全局配置（唯一配置入口）
 * ════════════════════════════════════════════════════════════════════════
 *
 *  这是整个后端**唯一**需要修改的配置文件。
 *  每一项都可以用两种方式设置，优先级从高到低：
 *    1. 环境变量 / .env 文件（推荐，便于不同机器使用不同值）
 *    2. 下面 DEFAULTS 里写死的默认值（改这里也可以）
 *
 *  也就是说：你既可以复制 .env.example 为 .env 来改，
 *  也可以直接改下面的 DEFAULTS。两种方式都行，互不冲突。
 * ────────────────────────────────────────────────────────────────────────
 */

import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 项目根目录（本文件位于 <root>/src/config.ts）
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 把相对路径解析为基于项目根目录的绝对路径 */
function resolvePath(p: string): string {
  return path.isAbsolute(p) ? p : path.resolve(ROOT, p);
}

/** 读取环境变量，未设置时回退到默认值 */
function env(key: string, fallback: string): string {
  const v = process.env[key];
  return v !== undefined && v !== '' ? v : fallback;
}

// ── 默认值（没有 .env 时使用，可直接在此修改）─────────────────────────────
const DEFAULTS = {
  PORT: '8000',
  DATABASE_FILE: './ontoprompt.db',
  UPLOADS_DIR: './uploads',
  SECRET_KEY: 'dev-secret-key-please-change-in-production',
  ENCRYPTION_KEY: '', // 留空 = 从 SECRET_KEY 自动派生
  FIRST_ADMIN_USER: 'admin',
  FIRST_ADMIN_PASSWORD: 'changeme123',
  ACCESS_TOKEN_EXPIRE_MINUTES: '1440', // 24 小时
  CORS_ORIGINS: 'http://localhost:5173,http://127.0.0.1:5173',
};

export const config = {
  /** 根目录绝对路径 */
  rootDir: ROOT,

  /** HTTP 服务监听端口 */
  port: parseInt(env('PORT', DEFAULTS.PORT), 10),

  /** SQLite 数据库文件的绝对路径 */
  databaseFile: resolvePath(env('DATABASE_FILE', DEFAULTS.DATABASE_FILE)),

  /** 上传文件存放目录的绝对路径 */
  uploadsDir: resolvePath(env('UPLOADS_DIR', DEFAULTS.UPLOADS_DIR)),

  /** JWT 签名密钥 */
  secretKey: env('SECRET_KEY', DEFAULTS.SECRET_KEY),

  /** API Key 加密密钥（空字符串表示从 secretKey 派生）*/
  encryptionKey: env('ENCRYPTION_KEY', DEFAULTS.ENCRYPTION_KEY),

  /** 首个管理员账号 */
  firstAdminUser: env('FIRST_ADMIN_USER', DEFAULTS.FIRST_ADMIN_USER),
  firstAdminPassword: env('FIRST_ADMIN_PASSWORD', DEFAULTS.FIRST_ADMIN_PASSWORD),

  /** 登录令牌有效期（分钟）*/
  accessTokenExpireMinutes: parseInt(
    env('ACCESS_TOKEN_EXPIRE_MINUTES', DEFAULTS.ACCESS_TOKEN_EXPIRE_MINUTES),
    10,
  ),

  /** 允许跨域的前端来源列表 */
  corsOrigins: env('CORS_ORIGINS', DEFAULTS.CORS_ORIGINS)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),

  /** 是否为开发模式（影响错误信息详细程度）*/
  isDev: env('NODE_ENV', 'development') !== 'production',
} as const;

export type Config = typeof config;
