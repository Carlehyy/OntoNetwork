import type { Request, Response, NextFunction, RequestHandler } from 'express';

/**
 * 包装 async 路由处理函数，自动把抛出的异常转交给 Express 错误中间件。
 * 这样每个路由都不必写 try/catch，错误统一在 error-handler 里处理。
 */
export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
