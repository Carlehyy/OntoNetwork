/** 本体项目路由，对应原版 app/routers/ontologies.py。前缀 /api/v1/ontologies */
import { Router } from 'express';
import { asyncHandler } from '../lib/async-handler.js';
import { ok, created, noContent } from '../lib/respond.js';
import { httpError } from '../lib/errors.js';
import { repos, getDb, genId } from '../db/index.js';
import { requireUser } from '../middleware/auth.js';
import { ontologyOut, ontologyListItem } from '../projections.js';
import { OntologyCreate, OntologyUpdate, clean } from '../schemas.js';

export const ontologiesRouter = Router();

ontologiesRouter.use(requireUser);

ontologiesRouter.get(
  '',
  asyncHandler(async (req, res) => {
    const name = typeof req.query.name === 'string' ? req.query.name : undefined;
    const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
    const pageSize = Math.max(1, parseInt(String(req.query.page_size ?? '20'), 10) || 20);
    const db = getDb();

    const where = name ? 'WHERE name LIKE ?' : '';
    const likeParam = name ? [`%${name}%`] : [];

    const total = Number(db.prepare(`SELECT COUNT(*) AS n FROM ontology_projects ${where}`).get(...likeParam)?.n ?? 0);
    const rows = db
      .prepare(`SELECT * FROM ontology_projects ${where} ORDER BY updated_at DESC LIMIT ? OFFSET ?`)
      .all(...likeParam, pageSize, (page - 1) * pageSize);

    ok(res, {
      items: rows.map(ontologyListItem),
      total,
      page,
      page_size: pageSize,
    });
  }),
);

ontologiesRouter.post(
  '',
  asyncHandler(async (req, res) => {
    const body = OntologyCreate.parse(req.body);
    // 重名检查（大小写不敏感的精确匹配，对应原版 ilike(name)）
    const existing = getDb()
      .prepare('SELECT id FROM ontology_projects WHERE name = ? COLLATE NOCASE LIMIT 1')
      .get(body.name);
    if (existing) {
      throw httpError.conflict({
        error: 'DUPLICATE_NAME',
        message: `Ontology 名称「${body.name}」已存在`,
        existing_id: existing.id,
      });
    }
    const project = repos.ontologyProjects.insert({
      id: genId(),
      name: body.name,
      domain: body.domain,
      description: body.description ?? null,
      created_by: String(req.user!.id),
    });
    created(res, ontologyOut(project));
  }),
);

ontologiesRouter.get(
  '/:ontology_id',
  asyncHandler(async (req, res) => {
    const p = repos.ontologyProjects.findById(req.params.ontology_id);
    if (!p) throw httpError.notFound('Not found');
    ok(res, ontologyOut(p));
  }),
);

ontologiesRouter.put(
  '/:ontology_id',
  asyncHandler(async (req, res) => {
    const p = repos.ontologyProjects.findById(req.params.ontology_id);
    if (!p) throw httpError.notFound('Not found');
    const body = OntologyUpdate.parse(req.body);
    const updated = repos.ontologyProjects.update(req.params.ontology_id, clean(body));
    ok(res, ontologyOut(updated!));
  }),
);

ontologiesRouter.delete(
  '/:ontology_id',
  asyncHandler(async (req, res) => {
    const id = req.params.ontology_id;
    const p = repos.ontologyProjects.findById(id);
    if (!p) throw httpError.notFound('Not found');
    // 级联删除子表（原版依赖数据库外键 CASCADE，这里显式删除，更直观可控）
    repos.entities.deleteWhere({ ontology_id: id });
    repos.relations.deleteWhere({ ontology_id: id });
    repos.logicRules.deleteWhere({ ontology_id: id });
    repos.actions.deleteWhere({ ontology_id: id });
    repos.uploadedFiles.deleteWhere({ ontology_id: id });
    repos.extractionTasks.deleteWhere({ ontology_id: id });
    repos.ontologyProjects.delete(id);
    noContent(res);
  }),
);
