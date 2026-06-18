/**
 * 密码哈希，对应原版 auth_service 的 passlib bcrypt。
 * 用纯 JS 的 bcryptjs（无需本地编译，Windows 同样可用）。
 */
import bcrypt from 'bcryptjs';

export function hashPassword(plain: string): string {
  return bcrypt.hashSync(plain, 10);
}

export function verifyPassword(plain: string, hashed: string): boolean {
  try {
    return bcrypt.compareSync(plain, hashed);
  } catch {
    return false;
  }
}
