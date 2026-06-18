/**
 * LLM 调用与响应解析，对应原版 app/services/llm_service.py。
 *
 * - 支持 provider = "anthropic"（Anthropic SDK）与其它（OpenAI 兼容 SDK，含 api_base 指向本地/自建服务）。
 * - 响应解析三级容错：标准 JSON.parse → jsonrepair（按需加载，缺失则跳过）→ 截取首尾大括号再试。
 * - 第二轮关系补全 infer_relations 失败时返回空数组（非致命），与原版一致。
 */

export interface LlmConfig {
  provider: string;
  api_key: string;
  api_base?: string | null;
}

type AnyObj = Record<string, unknown>;
interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/** 主提取：从文本中抽取本体 JSON（带重试）*/
export async function extractOntology(
  text: string,
  promptContent: string,
  modelConfig: LlmConfig,
  modelName: string,
  retryCount = 3,
): Promise<AnyObj> {
  const messages: ChatMessage[] = [
    { role: 'system', content: promptContent },
    { role: 'user', content: `请从以下文档中提取本体信息，以JSON格式返回：\n\n${text}` },
  ];

  let lastErr: unknown;
  for (let attempt = 0; attempt < retryCount; attempt++) {
    try {
      const raw = await callLlm(modelConfig, modelName, messages);
      return await parseResponse(raw);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

/** 第二轮：补全实体间遗漏的层级/关联关系（失败不致命）*/
export async function inferRelations(
  entities: AnyObj[],
  existingRelations: AnyObj[],
  text: string,
  modelConfig: LlmConfig,
  modelName: string,
): Promise<AnyObj[]> {
  if (entities.length < 3) return [];

  const entityLines = entities
    .slice(0, 50)
    .map((e) => `- ${String(e.name_cn ?? '?')} (${String(e.type ?? '?')}): ${String(e.description ?? '').slice(0, 60)}`)
    .join('\n');

  const existingSet = new Set<string>();
  for (const r of existingRelations) {
    if (r.source && r.target) existingSet.add(`${String(r.source)}\u0000${String(r.type)}\u0000${String(r.target)}`);
  }

  const systemPrompt =
    '你是本体关系补全专家。给定已提取实体列表和原始文档，找出实体间遗漏的层级和关联关系。\n\n' +
    '关系类型（只能使用以下类型）：IS-A、PART-OF、INSTANCE-OF、supply、stores、processes、treats、causes、关联\n\n' +
    '重点寻找：\n' +
    '1. IS-A：A 是 B 的一种（如 销售费用 IS-A 费用）\n' +
    '2. PART-OF：A 是 B 的组成部分（如 流动资产 PART-OF 资产）\n' +
    '3. INSTANCE-OF：A 是 B 的具体实例（如 华为供应链 INSTANCE-OF S级战略客户）\n\n' +
    '要求：\n' +
    '- 只输出新发现的关系，不要重复已有关系\n' +
    '- source 和 target 必须是实体列表中的 name_cn\n' +
    '- 每对实体最多一条关系\n' +
    '- 至少找 10 条，最多 30 条\n\n' +
    '返回 JSON（不要有其他文字）：{"relations": [{"source": "A", "target": "B", "type": "IS-A", "confidence": 0.85}]}';

  const userMsg = `已提取实体：\n${entityLines}\n\n文档节选：\n${text.slice(0, 2500)}`;

  try {
    const raw = await callLlm(modelConfig, modelName, [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userMsg },
    ]);
    const parsed = await parseResponse(raw);
    const candidates: AnyObj[] = Array.isArray((parsed as AnyObj).relations)
      ? ((parsed as AnyObj).relations as AnyObj[])
      : Array.isArray(parsed)
        ? (parsed as unknown as AnyObj[])
        : [];

    const newRels: AnyObj[] = [];
    for (const r of candidates) {
      if (typeof r !== 'object' || r === null) continue;
      const key = `${String(r.source ?? '')}\u0000${String(r.type ?? '')}\u0000${String(r.target ?? '')}`;
      if (r.source && r.target && !existingSet.has(key)) {
        newRels.push(r);
        existingSet.add(key);
      }
    }
    return newRels;
  } catch {
    return []; // 非致命
  }
}

/** 调用底层 LLM，返回原始文本响应 */
async function callLlm(cfg: LlmConfig, model: string, messages: ChatMessage[]): Promise<string> {
  if (cfg.provider === 'anthropic') {
    const Anthropic = (await import('@anthropic-ai/sdk')).default;
    const client = new Anthropic({ apiKey: cfg.api_key });
    const resp = await client.messages.create({
      model: model || 'claude-3-5-haiku-20241022',
      max_tokens: 8192,
      system: messages[0].content,
      messages: [{ role: 'user', content: messages[1].content + '\n\n```json\n{' }],
    });
    const first = resp.content[0];
    const textOut = first && first.type === 'text' ? first.text : '';
    return '{' + textOut;
  }

  // OpenAI 及兼容服务
  const OpenAI = (await import('openai')).default;
  const client = new OpenAI({
    apiKey: cfg.api_key,
    ...(cfg.api_base ? { baseURL: cfg.api_base } : {}),
    timeout: 300_000,
  });
  const resp = await client.chat.completions.create({
    model: model || 'gpt-4o-mini',
    messages: messages.map((m) => ({ role: m.role, content: m.content })),
    response_format: { type: 'json_object' },
    max_tokens: 16384,
  });
  return resp.choices[0]?.message?.content ?? '';
}

// jsonrepair 是可选的兜底依赖：缓存一次加载结果，缺失时返回 null（自动降级，不影响主流程）
let _jsonrepairPromise: Promise<((s: string) => string) | null> | null = null;
function loadJsonRepair(): Promise<((s: string) => string) | null> {
  if (!_jsonrepairPromise) {
    _jsonrepairPromise = import('jsonrepair')
      .then((m) => m.jsonrepair)
      .catch(() => null);
  }
  return _jsonrepairPromise;
}

/** 解析 LLM 返回的 JSON 文本（三级容错）*/
export async function parseResponse(raw: string): Promise<AnyObj> {
  if (!raw) throw new Error('Empty LLM response');

  let text = raw.trim();
  // 去掉 markdown 代码围栏
  text = text.replace(/^```(?:json)?\s*\n?/i, '');
  text = text.replace(/\n?```\s*$/i, '').trim();
  // 去掉 JSON 字符串里非法的控制字符
  text = text.replace(CONTROL_CHARS, '');

  // 1) 直接解析
  try {
    return JSON.parse(text) as AnyObj;
  } catch {
    /* 继续 */
  }

  // 2) jsonrepair（按需加载，缺失则跳过 —— 降级）
  try {
    const repair = await loadJsonRepair();
    if (repair) {
      const result = JSON.parse(repair(text));
      if (result && typeof result === 'object') return result as AnyObj;
    }
  } catch {
    /* 继续 */
  }

  // 3) 截取首尾大括号再试
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start !== -1 && end > start) {
    try {
      return JSON.parse(text.slice(start, end + 1)) as AnyObj;
    } catch {
      /* 继续 */
    }
  }

  throw new Error(`Cannot parse LLM response as JSON: ${raw.slice(0, 300)}`);
}
