/**
 * API Key 的对称加解密，对应原版 encryption_service（原版用 Python 的 Fernet）。
 *
 * 这里改用 Node 内置 crypto 的 AES-256-GCM，**零第三方依赖**：
 *   - 密钥来自 config.encryptionKey；若为空，则从 secretKey 派生（sha256）。
 *   - 输出格式：base64( iv[12] | authTag[16] | ciphertext )
 *
 * 降级策略：解密失败（例如更换了密钥导致旧数据无法解开）时不会抛异常使服务崩溃，
 * 而是返回空字符串并打印警告 —— 调用方（LLM 服务）会因此得到"缺少 API Key"的明确提示。
 */
import crypto from 'node:crypto';
import { config } from '../config.js';
import { log } from './logger.js';

function getKey(): Buffer {
  const raw = config.encryptionKey || config.secretKey;
  // 统一派生成 32 字节密钥，保证 AES-256 可用且与输入长度无关
  return crypto.createHash('sha256').update(raw).digest();
}

export function encrypt(plaintext: string): string {
  if (!plaintext) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString('base64');
}

export function decrypt(ciphertext: string): string {
  if (!ciphertext) return '';
  try {
    const buf = Buffer.from(ciphertext, 'base64');
    const iv = buf.subarray(0, 12);
    const tag = buf.subarray(12, 28);
    const enc = buf.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', getKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
  } catch {
    log.warn('API Key 解密失败（可能是 SECRET_KEY/ENCRYPTION_KEY 变更过）。将按"未配置 Key"处理。');
    return '';
  }
}
