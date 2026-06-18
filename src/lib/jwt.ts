/**
 * JWT 签发与校验（HS256），对应原版 auth_service 的 create_access_token / decode_token。
 */
import jwt from 'jsonwebtoken';
import { config } from '../config.js';

export interface TokenPayload {
  sub: string; // user id
  role: string;
  [k: string]: unknown;
}

export function createAccessToken(data: { sub: string; role: string }): string {
  return jwt.sign(data, config.secretKey, {
    algorithm: 'HS256',
    expiresIn: `${config.accessTokenExpireMinutes}m`,
  });
}

/** 校验并解码 token；失败时抛出异常（由调用方处理为 401） */
export function decodeToken(token: string): TokenPayload {
  return jwt.verify(token, config.secretKey, { algorithms: ['HS256'] }) as TokenPayload;
}
