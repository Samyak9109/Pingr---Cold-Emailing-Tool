import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { env } from './env.js';
import { AppError, errorHandler } from './lib/errors.js';
import { analyticsRouter } from './routes/analytics.js';
import { draftsRouter, templatesRouter, usageRouter } from './routes/drafts.js';
import { matchRouter, signalsRouter } from './routes/match.js';
import { hiringRouter } from './routes/hiring.js';
import { mailDraftsRouter } from './routes/mailDrafts.js';
import { outreachRouter } from './routes/outreach.js';
import { tasksRouter } from './routes/tasks.js';
import { emailsRouter, peopleRouter, sourcesRouter } from './routes/people.js';
import { profileRouter, resumeRouter } from './routes/profile.js';
import { dataRouter, settingsRouter, signalActionsRouter } from './routes/settings.js';

export function createApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: env.ALLOWED_ORIGINS, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] }));
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests', code: 'RATE_LIMITED' } }));

  app.get('/api/health', (_req, res) => { res.json({ ok: true, time: new Date().toISOString() }); });
  app.use('/api/profile', profileRouter);
  app.use('/api/resume', resumeRouter);
  app.use('/api/people', peopleRouter);
  app.use('/api/sources', sourcesRouter);
  app.use('/api/emails', emailsRouter);
  app.use('/api/match', matchRouter);
  app.use('/api/signals', signalsRouter);
  app.use('/api/signals', signalActionsRouter);
  app.use('/api/templates', templatesRouter);
  app.use('/api/drafts', draftsRouter);
  app.use('/api/usage', usageRouter);
  app.use('/api/outreach', outreachRouter);
  app.use('/api/analytics', analyticsRouter);
  app.use('/api/settings', settingsRouter);
  app.use('/api/data', dataRouter);
  app.use('/api/tasks', tasksRouter);
  app.use('/api/hiring', hiringRouter);
  app.use('/api/mail-drafts', mailDraftsRouter);
  app.use('/api', (_req, _res, next) => next(new AppError(404, 'NOT_FOUND', 'Unknown API route')));

  // Production / Docker: serve the built client from the same origin.
  if (env.STATIC_DIR && fs.existsSync(env.STATIC_DIR)) {
    app.use(express.static(env.STATIC_DIR));
    app.get('*', (_req, res) => { res.sendFile(path.join(env.STATIC_DIR!, 'index.html')); });
  }
  app.use(errorHandler);
  return app;
}
