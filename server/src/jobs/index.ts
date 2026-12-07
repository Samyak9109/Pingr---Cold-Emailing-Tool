import cron from 'node-cron';
import { logger } from '../lib/logger.js';
import { followUpTick } from './followUpGenerator.js';
import { processGenerateJobs, recoverStuck } from './queue.js';
import { replyTick } from './replyPoller.js';
import { sendTick } from './sendWorker.js';
import { signalTick } from './signalRefresher.js';

export function startJobs(): void {
  recoverStuck();
  cron.schedule('* * * * *', () => { sendTick().catch((e) => logger.error({ err: (e as Error).message }, 'sendTick')); });
  cron.schedule('*/5 * * * *', () => { void replyTick(); });
  cron.schedule('17 * * * *', () => { followUpTick().catch((e) => logger.error({ err: (e as Error).message }, 'followUpTick')); });
  cron.schedule('30 3 * * *', () => { void signalTick(); });
  setInterval(() => { void processGenerateJobs(); }, 2000).unref();
  logger.info('background jobs started');
}
