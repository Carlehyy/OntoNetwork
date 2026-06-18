/**
 * 统一响应封装。前端拦截器约定：成功响应形如 { data, message? }，
 * 删除返回 204 无 body。这里把这些约定收敛成几个小助手，保证全站一致。
 */
import type { Response } from 'express';

/** 200 + { data, message? } */
export function ok(res: Response, data: unknown, message?: string): void {
  res.json(message !== undefined ? { data, message } : { data });
}

/** 201 + { data } */
export function created(res: Response, data: unknown): void {
  res.status(201).json({ data });
}

/** 204 无内容（用于删除）*/
export function noContent(res: Response): void {
  res.status(204).end();
}

/** 200 + { message }（用于无数据返回的操作，如改密码、更新规则）*/
export function message(res: Response, msg: string): void {
  res.json({ message: msg });
}
