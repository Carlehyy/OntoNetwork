/** 抽取任务触发与状态查询，对应原版 app/routers/extraction.py。前缀 /api/v1/ontologies/:ontology_id/execute */
import { Router } from 'express';
import { asyncHandler } from '../lib/async-handler.js';
import { ok } from '../lib/respond.js';
import { httpError } from '../lib/errors.js';
import { repos, genId } from '../db/index.js';
import { requireUser } from '../middleware/auth.js';
import { taskOut } from '../projections.js';
import { ExtractionRequest } from '../schemas.js';
import { startExtraction } from '../services/extraction.service.js';

export const extractionRouter = Router({ mergeParams: true });
extractionRouter.use(requireUser);

extractionRouter.post(
  '',
  asyncHandler(async (req, res) => {
    const ontologyId = req.params.ontology_id;
    const body = ExtractionRequest.parse(req.body);
    const project = repos.ontologyProjects.findById(ontologyId);
    if (!project) throw httpError.notFound('Ontology not found');

    const task = repos.extractionTasks.insert({
      id: genId(),
      ontology_id: ontologyId,
      prompt_id: body.prompt_id,
      model_id: body.model_id,
      status: 'queued',
      parameters: { model_name: body.model_name, file_ids: body.file_ids ?? null, constraints: body.constraints ?? [] },
      progress: { stage: 'queued', pct: 0 },
    });

    repos.ontologyProjects.update(ontologyId, { status: 'creating' });

    // 进程内后台执行（对应原版 Celery / 后台线程），不阻塞本次请求
    startExtraction(String(task.id));

    ok(res, { task_id: task.id }, 'Extraction queued');
  }),
);

extractionRouter.get(
  '/status',
  asyncHandler(async (req, res) => {
    const taskId = typeof req.query.task_id === 'string' ? req.query.task_id : '';
    const task = repos.extractionTasks.findOne({ id: taskId, ontology_id: req.params.ontology_id });
    if (!task) throw httpError.notFound('Task not found');
    ok(res, taskOut(task));
  }),
);
