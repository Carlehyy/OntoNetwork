/** 实体 CRUD，对应原版 app/routers/entities.py。前缀 /api/v1/ontologies/:ontology_id/entities */
import { Router } from 'express';
import { asyncHandler } from '../lib/async-handler.js';
import { ok, created, noContent } from '../lib/respond.js';
import { httpError } from '../lib/errors.js';
import { repos, genId } from '../db/index.js';
import { requireUser } from '../middleware/auth.js';
import { entityOut } from '../projections.js';
import { EntityCreate, EntityUpdate, clean } from '../schemas.js';

export const entitiesRouter = Router({ mergeParams: true });
entitiesRouter.use(requireUser);

entitiesRouter.get(
  '',
  asyncHandler(async (req, res) => {
    const items = repos.entities.findAll({ ontology_id: req.params.ontology_id });
    ok(res, items.map(entityOut));
  }),
);

entitiesRouter.post(
  '',
  asyncHandler(async (req, res) => {
    const body = EntityCreate.parse(req.body);
    const e = repos.entities.insert({ id: genId(), ontology_id: req.params.ontology_id, ...clean(body) });
    created(res, entityOut(e));
  }),
);

entitiesRouter.get(
  '/:entity_id',
  asyncHandler(async (req, res) => {
    const e = repos.entities.findOne({ id: req.params.entity_id, ontology_id: req.params.ontology_id });
    if (!e) throw httpError.notFound('Not found');
    ok(res, entityOut(e));
  }),
);

entitiesRouter.put(
  '/:entity_id',
  asyncHandler(async (req, res) => {
    const e = repos.entities.findOne({ id: req.params.entity_id, ontology_id: req.params.ontology_id });
    if (!e) throw httpError.notFound('Not found');
    const body = EntityUpdate.parse(req.body);
    const updated = repos.entities.update(req.params.entity_id, clean(body));
    ok(res, entityOut(updated!));
  }),
);

entitiesRouter.delete(
  '/:entity_id',
  asyncHandler(async (req, res) => {
    const e = repos.entities.findOne({ id: req.params.entity_id, ontology_id: req.params.ontology_id });
    if (!e) throw httpError.notFound('Not found');
    // 级联删除引用该实体的关系（原版依赖外键 CASCADE）
    repos.relations.deleteWhere({ source_entity: req.params.entity_id });
    repos.relations.deleteWhere({ target_entity: req.params.entity_id });
    repos.entities.delete(req.params.entity_id);
    noContent(res);
  }),
);
