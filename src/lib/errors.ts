/**
 * 统一的应用级错误。
 * status: HTTP 状态码；detail: 返回给前端的内容（字符串或对象，与原版 FastAPI 的 detail 字段一致）。
 * hint: （可选）给开发者/用户的友好排查提示，记录到服务端日志，不返回给前端。
 */
export class AppError extends Error {
  status: number;
  detail: unknown;
  hint?: string;

  constructor(status: number, detail: unknown, hint?: string) {
    super(typeof detail === 'string' ? detail : JSON.stringify(detail));
    this.name = 'AppError';
    this.status = status;
    this.detail = detail;
    this.hint = hint;
  }
}

// 一组常用的快捷构造函数，让路由代码更易读
export const httpError = {
  badRequest: (detail: unknown = 'Bad request', hint?: string) => new AppError(400, detail, hint),
  unauthorized: (detail: unknown = 'Invalid credentials', hint?: string) => new AppError(401, detail, hint),
  forbidden: (detail: unknown = 'Not authenticated', hint?: string) => new AppError(403, detail, hint),
  notFound: (detail: unknown = 'Not found', hint?: string) => new AppError(404, detail, hint),
  conflict: (detail: unknown = 'Conflict', hint?: string) => new AppError(409, detail, hint),
  unprocessable: (detail: unknown = 'Validation error', hint?: string) => new AppError(422, detail, hint),
  internal: (detail: unknown = 'Internal error', hint?: string) => new AppError(500, detail, hint),
};

/** 把任意抛出的异常转成可读的一行字符串 */
export function errMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === 'string') return e;
  try {
    return JSON.stringify(e);
  } catch {
    return String(e);
  }
}
