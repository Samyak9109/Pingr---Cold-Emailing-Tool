import { Router } from 'express';
import { z } from 'zod';
import { AppError, ah } from '../lib/errors.js';
import { discoverForCompanies, listHiring } from '../services/discovery.js';
import { runTask } from '../services/tasks.js';

export const hiringRouter = Router();

/** Companies with active tech hiring signals, whether or not we know anyone there yet. */
hiringRouter.get('/', ah(async (req, res) => {
  const q = z.object({ query: z.string().optional(), role_category: z.string().optional(), only_without_people: z.enum(['1', '0']).optional() }).parse(req.query);
  res.json({ items: listHiring({ query: q.query, role_category: q.role_category, onlyWithoutPeople: q.only_without_people === '1' }) });
}));

hiringRouter.post('/discover', ah(async (req, res) => {
  const b = z.object({ limit: z.number().int().min(1).max(25).default(10) }).parse(req.body ?? {});
  const targets = listHiring({ onlyWithoutPeople: true, limit: b.limit });
  if (!targets.length) throw new AppError(404, 'NOTHING_TO_DO', 'No hiring companies are missing people. Refresh hiring signals first, or you already have contacts everywhere.');
  const ids = targets.map((t) => t.id);
  const id = runTask('discovery', `Finding people at ${ids.length} hiring companies`, (h) => discoverForCompanies(ids, h), { singleton: true, total: ids.length * 2 + 1 });
  res.status(202).json({ task_id: id, companies: targets.map((t) => t.name) });
}));

hiringRouter.post('/company', ah(async (req, res) => {
  const { company_id } = z.object({ company_id: z.number().int() }).parse(req.body);
  const id = runTask('discovery', 'Finding people at this company', (h) => discoverForCompanies([company_id], h), { total: 3 });
  res.status(202).json({ task_id: id });
}));
