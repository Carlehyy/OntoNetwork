/** 动作 CRUD，对应原版 app/routers/actions.py。前缀 /api/v1/ontologies/:ontology_id/actions */
import { Router } from 'express';
import { asyncHandler } from '../lib/async-handler.js';
import { ok, created, noContent } from '../lib/respond.js';
import { httpError } from '../lib/errors.js';
import { repos, genId } from '../db/index.js';
import { requireUser } from '../middleware/auth.js';
import { actionOut } from '../projections.js';
import { ActionCreate, ActionUpdate, clean } from '../schemas.js';

export const actionsRouter = Router({ mergeParams: true });
actionsRouter.use(requireUser);

actionsRouter.get(
  '',
  asyncHandler(async (req, res) => {
    const items = repos.actions.findAll({ ontology_id: req.params.ontology_id });
    ok(res, items.map(actionOut));
  }),
);

actionsRouter.post(
  '',
  asyncHandler(async (req, res) => {
    const body = ActionCreate.parse(req.body);
    const a = repos.actions.insert({ id: genId(), ontology_id: req.params.ontology_id, ...clean(body) });
    created(res, actionOut(a));
  }),
);

actionsRouter.get(
  '/:action_id',
  asyncHandler(async (req, res) => {
    const a = repos.actions.findOne({ id: req.params.action_id, ontology_id: req.params.ontology_id });
    if (!a) throw httpError.notFound('Not found');
    ok(res, actionOut(a));
  }),
);

actionsRouter.put(
  '/:action_id',
  asyncHandler(async (req, res) => {
    const a = repos.actions.findOne({ id: req.params.action_id, ontology_id: req.params.ontology_id });
    if (!a) throw httpError.notFound('Not found');
    const body = ActionUpdate.parse(req.body);
    const updated = repos.actions.update(req.params.action_id, clean(body));
    ok(res, actionOut(updated!));
  }),
);

actionsRouter.delete(
  '/:action_id',
  asyncHandler(async (req, res) => {
    const a = repos.actions.findOne({ id: req.params.action_id, ontology_id: req.params.ontology_id });
    if (!a) throw httpError.notFound('Not found');
    repos.actions.delete(req.params.action_id);
    noContent(res);
  }),
);
