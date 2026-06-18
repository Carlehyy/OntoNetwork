/**
 * 程序入口：抑制无关告警 → 初始化数据库 → 写入种子数据 → 启动 HTTP 服务。
 * 启动与异常信息都尽量友好、可定位。
 */

// 1) 抑制 node:sqlite 的实验性特性告警（功能稳定，仅为提示，避免干扰控制台）
const _origEmitWarning = process.emitWarning.bind(process) as (...args: unknown[]) => void;
process.emitWarning = ((warning: unknown, ...rest: unknown[]) => {
  const msg = typeof warning === 'string' ? warning : (warning as Error)?.message;
  if (msg && (msg.includes('SQLite is an experimental feature') || msg.includes('punycode'))) return;
  _origEmitWarning(warning, ...rest);
}) as typeof process.emitWarning;

import { config } from './config.js';
import { log } from './lib/logger.js';
import { initDatabase } from './db/index.js';
import { runSeed } from './seed.js';
import { createApp } from './app.js';

async function main(): Promise<void> {
  log.banner('  OntoPrompt 后端 (TypeScript) 启动中…');

  // Node 版本提示（内置 SQLite 需要 22.5+）
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 5)) {
    log.warn(`当前 Node.js 版本为 ${process.versions.node}，低于推荐的 22.5。`);
    log.warn('若内置 SQLite 不可用，请升级 Node 或执行：npm install better-sqlite3');
  }

  try {
    await initDatabase();
  } catch (e) {
    log.error('数据库初始化失败：');
    // 这里的错误信息已是友好的多行中文提示
    // eslint-disable-next-line no-console
    console.error('\n' + (e instanceof Error ? e.message : String(e)) + '\n');
    process.exit(1);
  }

  try {
    runSeed();
  } catch (e) {
    log.error('种子数据初始化失败：', e instanceof Error ? e.message : String(e));
    process.exit(1);
  }

  const app = createApp();
  const server = app.listen(config.port, () => {
    log.banner('  ✅ OntoPrompt 后端已就绪');
    log.info(`本地地址：    http://localhost:${config.port}`);
    log.info(`健康检查：    http://localhost:${config.port}/health`);
    log.info(`API 前缀：    http://localhost:${config.port}/api/v1`);
    log.info(`默认管理员：  ${config.firstAdminUser} / ${config.firstAdminPassword}`);
    log.info('提示：前端开发服务器（vite）默认通过代理访问本服务，详见 README。');
  });

  // 端口占用等监听错误的友好提示
  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      log.error(`端口 ${config.port} 已被占用。请关闭占用该端口的程序，或在 .env 中修改 PORT 后重试。`);
    } else {
      log.error('HTTP 服务启动失败：', err.message);
    }
    process.exit(1);
  });

  // 全局兜底，避免未处理异常导致进程静默退出
  process.on('unhandledRejection', (reason) => {
    log.error('未处理的 Promise 拒绝：', reason instanceof Error ? reason.message : String(reason));
  });
  process.on('uncaughtException', (err) => {
    log.error('未捕获的异常：', err.message);
  });
}

void main();
