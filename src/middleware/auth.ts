/**
 * 鉴权中间件，对应原版 app/deps.py 的 get_current_user / require_admin。
 * 状态码与原版保持一致：
 *   - 无 Bearer 凭证        → 403 Not authenticated
 *   - token 无效/解析失败    → 401 Invalid token
 *   - 用户不存在或被禁用     → 401 Invalid credentials
 *   - 非管理员访问管理接口   → 403 Admin required
 */
import type { Request, Response, NextFunction } from 'express';
import { decodeToken } from '../lib/jwt.js';
import { httpError } from '../lib/errors.js';
import { repos } from '../db/index.js';

// 把已认证用户挂到 req.user 上
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: Record<string, unknown>;
    }
  }
}

export function requireUser(req: Request, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) {
    return next(httpError.forbidden('Not authenticated'));
  }
  let payload: { sub: string; role: string };
  try {
    payload = decodeToken(match[1]);
  } catch {
    return next(httpError.unauthorized('Invalid token'));
  }
  const user = repos.users.findById(payload.sub);
  if (!user || !user.is_active) {
    return next(httpError.unauthorized('Invalid credentials'));
  }
  req.user = user;
  next();
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user || req.user.role !== 'admin') {
    return next(httpError.forbidden('Admin required'));
  }
  next();
}
