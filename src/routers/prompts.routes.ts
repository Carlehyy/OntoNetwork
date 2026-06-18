/** Prompt 管理，对应原版 app/routers/prompts.py。前缀 /api/v1/prompts
 *  注意路由顺序：/templates 与 /by-domain/:domain 必须在 /:prompt_id 之前注册。 */
import { Router } from 'express';
import { asyncHandler } from '../lib/async-handler.js';
import { ok, created, noContent } from '../lib/respond.js';
import { httpError } from '../lib/errors.js';
import { repos, genId } from '../db/index.js';
import { requireUser } from '../middleware/auth.js';
import { promptOut } from '../projections.js';
import { PromptCreate, PromptUpdate, clean } from '../schemas.js';
import { BUILTIN_PROMPTS } from '../builtin.js';

export const promptsRouter = Router();
promptsRouter.use(requireUser);

promptsRouter.get(
  '/templates',
  asyncHandler(async (_req, res) => {
    ok(res, BUILTIN_PROMPTS);
  }),
);

promptsRouter.get(
  '',
  asyncHandler(async (req, res) => {
    const domain = typeof req.query.domain === 'string' ? req.query.domain : undefined;
    const items = domain ? repos.prompts.findAll({ domain }) : repos.prompts.findAll();
    ok(res, items.map(promptOut));
  }),
);

promptsRouter.post(
  '',
  asyncHandler(async (req, res) => {
    const body = PromptCreate.parse(req.body);
    const p = repos.prompts.insert({
      id: genId(),
      name: body.name,
      domain: body.domain,
      content: body.content,
      version: body.version,
      created_by: String(req.user!.id),
    });
    created(res, promptOut(p));
  }),
);

promptsRouter.get(
  '/by-domain/:domain',
  asyncHandler(async (req, res) => {
    const items = repos.prompts.findAll({ domain: req.params.domain });
    ok(res, items.map(promptOut));
  }),
);

promptsRouter.get(
  '/:prompt_id',
  asyncHandler(async (req, res) => {
    const p = repos.prompts.findById(req.params.prompt_id);
    if (!p) throw httpError.notFound('Not found');
    ok(res, promptOut(p));
  }),
);

promptsRouter.put(
  '/:prompt_id',
  asyncHandler(async (req, res) => {
    const p = repos.prompts.findById(req.params.prompt_id);
    if (!p) throw httpError.notFound('Not found');
    const body = PromptUpdate.parse(req.body);
    const updated = repos.prompts.update(req.params.prompt_id, clean(body));
    ok(res, promptOut(updated!));
  }),
);

promptsRouter.delete(
  '/:prompt_id',
  asyncHandler(async (req, res) => {
    const p = repos.prompts.findById(req.params.prompt_id);
    if (!p) throw httpError.notFound('Not found');
    repos.prompts.delete(req.params.prompt_id);
    noContent(res);
  }),
);
