/**
 * 全局错误处理中间件。把各类异常统一转换为前端期望的 JSON：{ detail: ... }
 * （与原版 FastAPI 的 HTTPException 行为一致）。
 *
 * - AppError：按其 status 与 detail 返回，并把 hint 记到服务端日志便于排查。
 * - ZodError：返回 422，detail 为可读的字段校验信息。
 * - 其它未知错误：返回 500，记录完整堆栈，给前端一个友好提示。
 */
import type { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { AppError, errMessage } from '../lib/errors.js';
import { log } from '../lib/logger.js';
import { config } from '../config.js';

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({ detail: `未找到路由：${req.method} ${req.path}` });
}

// Express 通过函数参数个数（4 个）识别错误处理中间件，next 必须保留
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  // 业务错误
  if (err instanceof AppError) {
    if (err.hint) log.warn(`[${req.method} ${req.path}] ${errMessage(err)} —— ${err.hint}`);
    res.status(err.status).json({ detail: err.detail });
    return;
  }

  // 入参校验错误
  if (err instanceof ZodError) {
    const detail = err.issues
      .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('; ');
    res.status(422).json({ detail });
    return;
  }

  // 未知错误：记录详情，返回友好信息
  log.error(`[${req.method} ${req.path}] 未捕获异常：`, err);
  res.status(500).json({
    detail: config.isDev ? `服务器内部错误：${errMessage(err)}` : '服务器内部错误，请查看后端日志获取详情。',
  });
}
