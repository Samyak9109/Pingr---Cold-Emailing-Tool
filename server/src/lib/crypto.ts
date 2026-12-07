import crypto from 'node:crypto';
import { env } from '../env.js';
import { AppError } from './errors.js';

export function parseKey(b64: string | undefined): Buffer {
  if (!b64) throw new AppError(500, 'NO_ENC_KEY', 'TOKEN_ENC_KEY is not set. Generate one with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'base64\'))"');
  const key = Buffer.from(b64, 'base64');
  if (key.length !== 32) throw new AppError(500, 'BAD_ENC_KEY', 'TOKEN_ENC_KEY must decode to exactly 32 bytes (base64)');
  return key;
}

/** AES-256-GCM. Output: v1.<iv>.<tag>.<ciphertext> (base64 parts). */
export function encryptWith(key: Buffer, plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), ct.toString('base64')].join('.');
}

export function decryptWith(key: Buffer, payload: string): string {
  const [v, iv, tag, ct] = payload.split('.');
  if (v !== 'v1' || !iv || !tag || !ct) throw new AppError(500, 'BAD_CIPHERTEXT', 'Unsupported ciphertext format');
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(ct, 'base64')), d.final()]).toString('utf8');
}

export const encrypt = (s: string): string => encryptWith(parseKey(env.TOKEN_ENC_KEY), s);
export const decrypt = (s: string): string => decryptWith(parseKey(env.TOKEN_ENC_KEY), s);
