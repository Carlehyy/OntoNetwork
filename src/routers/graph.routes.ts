/** 图谱数据与关系增删，对应原版 app/routers/graph.py。前缀 /api/v1/ontologies/:ontology_id/graph */
import { Router } from 'express';
import { asyncHandler } from '../lib/async-handler.js';
import { ok, noContent } from '../lib/respond.js';
import { httpError } from '../lib/errors.js';
import { repos, genId } from '../db/index.js';
import { requireUser } from '../middleware/auth.js';

export const graphRouter = Router({ mergeParams: true });
graphRouter.use(requireUser);

graphRouter.get(
  '',
  asyncHandler(async (req, res) => {
    const ontologyId = req.params.ontology_id;
    const project = repos.ontologyProjects.findById(ontologyId);
    if (!project) throw httpError.notFound('Ontology not found');

    const entities = repos.entities.findAll({ ontology_id: ontologyId });
    const relations = repos.relations.findAll({ ontology_id: ontologyId });

    const nodes = entities.map((e) => ({
      data: { id: e.id, label: e.name_cn, name_en: e.name_en, type: e.type, confidence: e.confidence },
    }));
    const edges = relations.map((r) => ({
      data: { id: r.id, source: r.source_entity, target: r.target_entity, label: r.type, confidence: r.confidence },
    }));

    ok(res, {
      nodes,
      edges,
      meta: { ontology_id: ontologyId, name: project.name, entity_count: nodes.length, relation_count: edges.length },
    });
  }),
);

graphRouter.post(
  '/relations',
  asyncHandler(async (req, res) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    if (!b.source_entity || !b.target_entity) {
      throw httpError.badRequest('source_entity 与 target_entity 不能为空');
    }
    const relation = repos.relations.insert({
      id: genId(),
      ontology_id: req.params.ontology_id,
      source_entity: b.source_entity,
      target_entity: b.target_entity,
      type: b.type ?? '关联',
      properties: (b.properties as Record<string, unknown>) ?? {},
      confidence: b.confidence ?? 1.0,
    });
    ok(res, {
      id: relation.id,
      source: relation.source_entity,
      target: relation.target_entity,
      type: relation.type,
    });
  }),
);

graphRouter.delete(
  '/relations/:relation_id',
  asyncHandler(async (req, res) => {
    const r = repos.relations.findOne({ id: req.params.relation_id, ontology_id: req.params.ontology_id });
    if (!r) throw httpError.notFound('Not found');
    repos.relations.delete(req.params.relation_id);
    noContent(res);
  }),
);
