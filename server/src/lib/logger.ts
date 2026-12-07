import pino from 'pino';
import { env } from '../env.js';

// No PII: never log email bodies, resume text, tokens or app passwords.
export const logger = pino({
  level: env.NODE_ENV === 'test' ? 'silent' : 'info',
  redact: ['req.headers.authorization', '*.password', '*.app_password', '*.secret', '*.api_key', '*.body', '*.resume_text'],
});
