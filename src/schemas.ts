/**
 * 入参校验 schema（Zod），对应原版 app/schemas/*.py（Pydantic）。
 * 校验失败由全局错误处理转成 422 + 可读信息。
 */
import { z } from 'zod';

/** 合法领域，对应原版 ontology.py 的 VALID_DOMAINS */
export const VALID_DOMAINS = ['供应链', '采购', '财务', '医疗', '金融', '法律', '教育', '科技', '制造', '能源', '其他'] as const;

// ── auth ──
export const LoginRequest = z.object({
  username: z.string(),
  password: z.string(),
});

export const RegisterRequest = z.object({
  username: z.string(),
  email: z.string().email('邮箱格式不正确'),
  password: z.string(),
});

export const PasswordChangeRequest = z.object({
  current_password: z.string(),
  new_password: z.string(),
});

// ── users ──
export const UserCreate = z.object({
  username: z.string(),
  email: z.string().email('邮箱格式不正确'),
  password: z.string(),
  role: z.string().default('viewer'),
});

export const UserUpdate = z.object({
  email: z.string().email('邮箱格式不正确').optional(),
  role: z.string().optional(),
  is_active: z.boolean().optional(),
});

// ── ontology ──
export const OntologyCreate = z.object({
  name: z.string(),
  domain: z.enum(VALID_DOMAINS, {
    errorMap: () => ({ message: `domain 必须是以下之一：${VALID_DOMAINS.join('、')}` }),
  }),
  description: z.string().nullish(),
});

export const OntologyUpdate = z.object({
  name: z.string().optional(),
  domain: z.string().optional(),
  description: z.string().nullish(),
  status: z.string().optional(),
  version: z.string().optional(),
});

// ── entity ──
export const EntityCreate = z.object({
  name_cn: z.string(),
  name_en: z.string().nullish(),
  type: z.string().nullish(),
  description: z.string().nullish(),
  properties: z.record(z.unknown()).default({}),
  confidence: z.number().nullish(),
});

export const EntityUpdate = z.object({
  name_cn: z.string().optional(),
  name_en: z.string().nullish(),
  type: z.string().nullish(),
  description: z.string().nullish(),
  properties: z.record(z.unknown()).optional(),
  confidence: z.number().nullish(),
});

// ── logic rule ──
export const LogicRuleCreate = z.object({
  name_cn: z.string(),
  name_en: z.string().nullish(),
  description: z.string().nullish(),
  formula: z.string().nullish(),
  confidence: z.number().nullish(),
  linked_entities: z.array(z.string()).nullish(),
});

export const LogicRuleUpdate = z.object({
  name_cn: z.string().optional(),
  name_en: z.string().nullish(),
  description: z.string().nullish(),
  formula: z.string().nullish(),
  confidence: z.number().nullish(),
  linked_entities: z.array(z.string()).nullish(),
});

// ── action ──
export const ActionCreate = z.object({
  name_cn: z.string(),
  name_en: z.string().nullish(),
  description: z.string().nullish(),
  execution_rule: z.string().nullish(),
  function_code: z.string().nullish(),
  linked_entities: z.array(z.string()).default([]),
  linked_logic_ids: z.array(z.string()).default([]),
  confidence: z.number().nullish(),
});

export const ActionUpdate = z.object({
  name_cn: z.string().optional(),
  name_en: z.string().nullish(),
  description: z.string().nullish(),
  execution_rule: z.string().nullish(),
  function_code: z.string().nullish(),
  linked_entities: z.array(z.string()).optional(),
  linked_logic_ids: z.array(z.string()).optional(),
  confidence: z.number().nullish(),
});

// ── model config ──
export const ModelConfigCreate = z.object({
  name: z.string(),
  provider: z.string(),
  api_key: z.string().nullish(),
  api_base: z.string().nullish(),
  models: z.array(z.string()).default([]),
});

export const ModelConfigUpdate = z.object({
  name: z.string().optional(),
  api_key: z.string().nullish(),
  api_base: z.string().nullish(),
  models: z.array(z.string()).optional(),
});

// ── extraction ──
export const ExtractionRequest = z.object({
  prompt_id: z.string(),
  model_id: z.string(),
  model_name: z.string(),
  file_ids: z.array(z.string()).nullish(),
  constraints: z.array(z.string()).nullish(),
});

// ── prompt ──
export const PromptCreate = z.object({
  name: z.string(),
  domain: z.string(),
  content: z.string(),
  version: z.string().default('v1.0'),
});

export const PromptUpdate = z.object({
  name: z.string().optional(),
  domain: z.string().optional(),
  content: z.string().optional(),
  version: z.string().optional(),
});

// ── settings ──
export const RuleUpdate = z.object({
  rule_key: z.string(),
  rule_value: z.string(),
});
export const RuleUpdateList = z.array(RuleUpdate);

/** 把已校验对象里的 undefined 去掉（保留显式 null），便于直接喂给仓储 */
export function clean<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out as Partial<T>;
}
