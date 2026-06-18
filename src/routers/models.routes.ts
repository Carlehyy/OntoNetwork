/** 模型配置管理，对应原版 app/routers/models.py。前缀 /api/v1/models */
import { Router } from 'express';
import { asyncHandler } from '../lib/async-handler.js';
import { ok, created, noContent } from '../lib/respond.js';
import { httpError, errMessage } from '../lib/errors.js';
import { repos, genId } from '../db/index.js';
import { requireUser } from '../middleware/auth.js';
import { modelConfigOut } from '../projections.js';
import { ModelConfigCreate, ModelConfigUpdate } from '../schemas.js';
import { encrypt, decrypt } from '../lib/crypto.js';

export const modelsRouter = Router();
modelsRouter.use(requireUser);

modelsRouter.get(
  '',
  asyncHandler(async (_req, res) => {
    ok(res, repos.modelConfigs.findAll().map(modelConfigOut));
  }),
);

modelsRouter.post(
  '',
  asyncHandler(async (req, res) => {
    const body = ModelConfigCreate.parse(req.body);
    const config = repos.modelConfigs.insert({
      id: genId(),
      name: body.name,
      provider: body.provider,
      api_base: body.api_base ?? null,
      api_key_encrypted: encrypt(body.api_key ?? ''),
      models: body.models,
      created_by: String(req.user!.id),
    });
    created(res, modelConfigOut(config));
  }),
);

modelsRouter.get(
  '/:model_id',
  asyncHandler(async (req, res) => {
    const c = repos.modelConfigs.findById(req.params.model_id);
    if (!c) throw httpError.notFound('Not found');
    ok(res, modelConfigOut(c));
  }),
);

modelsRouter.put(
  '/:model_id',
  asyncHandler(async (req, res) => {
    const c = repos.modelConfigs.findById(req.params.model_id);
    if (!c) throw httpError.notFound('Not found');
    const body = ModelConfigUpdate.parse(req.body);
    const patch: Record<string, unknown> = {};
    if (body.name != null) patch.name = body.name;
    if (body.api_key != null) patch.api_key_encrypted = encrypt(body.api_key);
    if (body.api_base != null) patch.api_base = body.api_base;
    if (body.models != null) patch.models = body.models;
    const updated = repos.modelConfigs.update(req.params.model_id, patch);
    ok(res, modelConfigOut(updated!));
  }),
);

modelsRouter.delete(
  '/:model_id',
  asyncHandler(async (req, res) => {
    const c = repos.modelConfigs.findById(req.params.model_id);
    if (!c) throw httpError.notFound('Not found');
    repos.modelConfigs.delete(req.params.model_id);
    noContent(res);
  }),
);

// 测试与模型服务的连通性，对应原版 POST /{model_id}/test
modelsRouter.post(
  '/:model_id/test',
  asyncHandler(async (req, res) => {
    const c = repos.modelConfigs.findById(req.params.model_id);
    if (!c) throw httpError.notFound('Not found');
    const apiKey = decrypt(String(c.api_key_encrypted ?? ''));
    const models = Array.isArray(c.models) ? (c.models as string[]) : [];
    try {
      if (c.provider === 'anthropic') {
        const Anthropic = (await import('@anthropic-ai/sdk')).default;
        const client = new Anthropic({ apiKey });
        const resp = await client.messages.create({
          model: models[0] || 'claude-3-5-haiku-20241022',
          max_tokens: 10,
          messages: [{ role: 'user', content: 'ping' }],
        });
        const first = resp.content[0];
        ok(res, { ok: true, response: first && first.type === 'text' ? first.text : '' });
      } else {
        const OpenAI = (await import('openai')).default;
        const client = new OpenAI({ apiKey, ...(c.api_base ? { baseURL: String(c.api_base) } : {}) });
        const resp = await client.chat.completions.create({
          model: models[0] || 'gpt-4o-mini',
          messages: [{ role: 'user', content: 'ping' }],
          max_tokens: 10,
        });
        ok(res, { ok: true, response: resp.choices[0]?.message?.content ?? '' });
      }
    } catch (e) {
      throw httpError.badRequest(`Connection failed: ${errMessage(e)}`);
    }
  }),
);
