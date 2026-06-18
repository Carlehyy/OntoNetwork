/** 逻辑规则 CRUD，对应原版 app/routers/logic.py。前缀 /api/v1/ontologies/:ontology_id/logic */
import { Router } from 'express';
import { asyncHandler } from '../lib/async-handler.js';
import { ok, created, noContent } from '../lib/respond.js';
import { httpError } from '../lib/errors.js';
import { repos, genId } from '../db/index.js';
import { requireUser } from '../middleware/auth.js';
import { logicOut } from '../projections.js';
import { LogicRuleCreate, LogicRuleUpdate, clean } from '../schemas.js';

export const logicRouter = Router({ mergeParams: true });
logicRouter.use(requireUser);

logicRouter.get(
  '',
  asyncHandler(async (req, res) => {
    const items = repos.logicRules.findAll({ ontology_id: req.params.ontology_id });
    ok(res, items.map(logicOut));
  }),
);

logicRouter.post(
  '',
  asyncHandler(async (req, res) => {
    const body = LogicRuleCreate.parse(req.body);
    const r = repos.logicRules.insert({ id: genId(), ontology_id: req.params.ontology_id, ...clean(body) });
    created(res, logicOut(r));
  }),
);

logicRouter.get(
  '/:logic_id',
  asyncHandler(async (req, res) => {
    const r = repos.logicRules.findOne({ id: req.params.logic_id, ontology_id: req.params.ontology_id });
    if (!r) throw httpError.notFound('Not found');
    ok(res, logicOut(r));
  }),
);

logicRouter.put(
  '/:logic_id',
  asyncHandler(async (req, res) => {
    const r = repos.logicRules.findOne({ id: req.params.logic_id, ontology_id: req.params.ontology_id });
    if (!r) throw httpError.notFound('Not found');
    const body = LogicRuleUpdate.parse(req.body);
    const updated = repos.logicRules.update(req.params.logic_id, clean(body));
    ok(res, logicOut(updated!));
  }),
);

logicRouter.delete(
  '/:logic_id',
  asyncHandler(async (req, res) => {
    const r = repos.logicRules.findOne({ id: req.params.logic_id, ontology_id: req.params.ontology_id });
    if (!r) throw httpError.notFound('Not found');
    repos.logicRules.delete(req.params.logic_id);
    noContent(res);
  }),
);
