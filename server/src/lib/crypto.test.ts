import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decryptWith, encryptWith, parseKey } from './crypto.js';

describe('AES-256-GCM', () => {
  const key = crypto.randomBytes(32);
  it('round-trips', () => expect(decryptWith(key, encryptWith(key, 'abcd efgh ijkl mnop'))).toBe('abcd efgh ijkl mnop'));
  it('uses a fresh IV', () => expect(encryptWith(key, 'x')).not.toBe(encryptWith(key, 'x')));
  it('detects tampering', () => {
    const [v, iv, tag, ct] = encryptWith(key, 'secret').split('.');
    const bad = Buffer.from(ct!, 'base64'); bad[0] = bad[0]! ^ 1;
    expect(() => decryptWith(key, [v, iv, tag, bad.toString('base64')].join('.'))).toThrow();
  });
  it('validates key length', () => expect(() => parseKey(Buffer.alloc(8).toString('base64'))).toThrow());
});
