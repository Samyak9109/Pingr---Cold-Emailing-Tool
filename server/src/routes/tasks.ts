import { Router } from 'express';
import { AppError, ah } from '../lib/errors.js';
import { dismissTask, getTask, listTasks } from '../services/tasks.js';

export const tasksRouter = Router();
tasksRouter.get('/', ah(async (req, res) => { res.json({ items: listTasks(typeof req.query.kind === 'string' ? req.query.kind : undefined) }); }));
tasksRouter.get('/:id', ah(async (req, res) => {
  const t = getTask(String(req.params.id));
  if (!t) throw new AppError(404, 'NOT_FOUND', 'Task not found (the server may have restarted)');
  res.json({ task: t });
}));
tasksRouter.delete('/:id', ah(async (req, res) => { dismissTask(String(req.params.id)); res.json({ ok: true }); }));
