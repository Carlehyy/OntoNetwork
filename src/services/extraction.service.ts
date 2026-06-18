/**
 * ════════════════════════════════════════════════════════════════════════
 *  抽取流水线，对应原版 app/tasks/extraction.py（原版用 Celery + Redis 异步执行）
 * ════════════════════════════════════════════════════════════════════════
 *
 *  降级说明：原版优先用 Celery 派发，连不上 Redis 时回退到后台线程同步执行。
 *  本实现直接采用**进程内后台异步执行**（fire-and-forget），即原版那条回退路径，
 *  因此无需 Redis、无需独立 worker，单机零额外依赖即可运行；用户体验与原版完全一致
 *  （提交后立即返回 task_id，前端轮询 /execute/status 获取进度）。
 *
 *  完整流程：加载文件 → 调 LLM 抽取 → 置信度校准 → 后处理校验（fatal 即失败）
 *           → 关系稀疏时二次补全 → 去重 → upsert 实体/关系/逻辑/动作 → 标记完成。
 */
import { repos, genId } from '../db/index.js';
import { decrypt } from '../lib/crypto.js';
import { log } from '../lib/logger.js';
import { extractOntology, inferRelations, type LlmConfig } from './llm.service.js';
import { PostHarnessValidator, bracketsBalanced } from '../engine/validator.js';

type AnyObj = Record<string, unknown>;

const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

function num(v: unknown, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) && n !== 0 ? n : v === 0 ? 0 : fallback;
}

function round3(x: number): number {
  return Math.round(x * 1000) / 1000;
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, x));
}

function arr(v: unknown): AnyObj[] {
  return Array.isArray(v) ? (v as AnyObj[]) : [];
}

function str(v: unknown): string {
  return v == null ? '' : String(v);
}

// ── 置信度校准（对应 _calibrate_confidence）────────────────────────────────
function calibrateConfidence(result: AnyObj): AnyObj {
  const entities = arr(result.entities);
  const relations = arr(result.relations);
  const logicRules = arr(result.logic_rules);
  const actions = arr(result.actions);

  const entityNames = new Set(entities.map((e) => str(e.name_cn)).filter(Boolean));

  const inGraph = new Set<string>();
  for (const r of relations) {
    inGraph.add(str(r.source));
    inGraph.add(str(r.target));
  }

  for (const e of entities) {
    const base = num(e.confidence, 0.85);
    let adj = 0;
    const props = (e.properties as AnyObj) || {};
    if (!(props && Object.keys(props).length > 0)) adj -= 0.1;
    if (!str(e.description).trim()) adj -= 0.05;
    if (inGraph.has(str(e.name_cn))) adj += 0.05;
    e.confidence = round3(clamp(base + adj, 0.3, 0.98));
  }

  for (const r of relations) {
    const base = num(r.confidence, 0.85);
    if (!entityNames.has(str(r.source)) || !entityNames.has(str(r.target))) {
      r.confidence = 0.3;
    } else {
      r.confidence = round3(clamp(base, 0.4, 0.98));
    }
  }

  for (const rule of logicRules) {
    const base = num(rule.confidence, 0.85);
    let adj = 0;
    if (!arr(rule.linked_entities).length && !(Array.isArray(rule.linked_entities) && rule.linked_entities.length)) adj -= 0.1;
    if (!str(rule.formula).trim()) adj -= 0.05;
    rule.confidence = round3(clamp(base + adj, 0.3, 0.98));
  }

  for (const action of actions) {
    const base = num(action.confidence, 0.85);
    const code = str(action.function_code).trim();
    let adj = 0;
    if (!code || code.length < 20) {
      adj -= 0.2;
    } else if (!bracketsBalanced(code)) {
      // 原版此处用 Python ast.parse 检查语法；Node 端用括号配平作等价的"明显损坏"判定
      adj -= 0.15;
    }
    const linked = Array.isArray(action.linked_entities) ? action.linked_entities : [];
    if (!linked.length) adj -= 0.05;
    action.confidence = round3(clamp(base + adj, 0.3, 0.98));
  }

  return result;
}

// ── 数据丰富度评分（对应 _richness）────────────────────────────────────────
function richness(obj: AnyObj): number {
  let score = 0;
  for (const attr of ['properties', 'function_code', 'formula', 'description', 'linked_entities']) {
    const val = obj[attr];
    if (val) score += JSON.stringify(val).length;
  }
  return score;
}

// ── 清理已存在的重名记录，保留最丰富的一条（对应 _dedup_existing）──────────
function dedupExisting(repo: typeof repos.entities, ontologyId: string, nameField: string): void {
  const rows = repo.findAll({ ontology_id: ontologyId });
  const seen = new Map<string, AnyObj>();
  for (const row of rows) {
    const key = str(row[nameField]);
    if (!key) continue;
    const incumbent = seen.get(key);
    if (!incumbent) {
      seen.set(key, row);
    } else if (richness(row) > richness(incumbent)) {
      repo.delete(str(incumbent.id));
      seen.set(key, row);
    } else {
      repo.delete(str(row.id));
    }
  }
}

// ── 实体名模糊解析（对应 _fuzzy_resolve_entity）────────────────────────────
function fuzzyResolveEntity(name: string, nameToId: Map<string, string>): string | null {
  if (!name) return null;
  const exact = nameToId.get(name);
  if (exact) return exact;
  const candidates: Array<[string, string]> = [];
  for (const [kn, eid] of nameToId.entries()) {
    if (kn && (name.includes(kn) || kn.includes(name))) candidates.push([kn, eid]);
  }
  if (candidates.length === 0) return null;
  const nameSet = new Set(name);
  candidates.sort((a, b) => {
    const ca = [...new Set(a[0])].filter((c) => nameSet.has(c)).length;
    const cb = [...new Set(b[0])].filter((c) => nameSet.has(c)).length;
    return cb - ca;
  });
  return candidates[0][1];
}

const TYPE_KEYWORDS: Record<string, string[]> = {
  supplier: ['供应商', '供货商', '厂商', '卖方'],
  material: ['物料', '原材料', '辅料', '零部件', '库存'],
  warehouse: ['仓库', '库存', '存储', '盘点', '入库', '出库'],
  product: ['产品', '成品', '半成品', '货物', '质量', '合格'],
  document: ['订单', '采购单', '合同', '审批', '单据'],
  process: ['流程', '工艺', '步骤', '采购', '质检', '物流'],
};
const STOP_CHARS = new Set('的和在是了或且，。、（）[]【】');

/** 后台启动一次抽取任务（不阻塞请求，对应原版的 .delay() / 后台线程）*/
export function startExtraction(taskId: string): void {
  void runExtraction(taskId).catch((e) => {
    log.error(`抽取任务 ${taskId} 异常：`, e instanceof Error ? e.message : String(e));
    try {
      repos.extractionTasks.update(taskId, { status: 'failed', error: e instanceof Error ? e.message : String(e) });
    } catch {
      /* ignore */
    }
  });
}

async function runExtraction(taskId: string): Promise<void> {
  const task = repos.extractionTasks.findById(taskId);
  if (!task) return;
  const ontologyId = str(task.ontology_id);

  const fail = (msg: string): void => {
    repos.extractionTasks.update(taskId, { status: 'failed', error: msg });
  };
  const setProgress = (stage: string, pct: number): void => {
    repos.extractionTasks.update(taskId, { progress: { stage, pct } });
  };

  repos.extractionTasks.update(taskId, { status: 'running', progress: { stage: 'loading files', pct: 10 } });

  const files = repos.uploadedFiles.findAll({ ontology_id: ontologyId });
  if (files.length === 0) return fail('No files uploaded');

  let combinedText = files
    .map((f) => str(f.converted_md))
    .filter(Boolean)
    .join('\n\n---\n\n');
  if (!combinedText.trim()) return fail('No text content found in files');
  combinedText = combinedText.replace(CONTROL_CHARS, '');

  const modelCfg = repos.modelConfigs.findById(str(task.model_id));
  const prompt = repos.prompts.findById(str(task.prompt_id));
  if (!modelCfg || !prompt) return fail('Model or prompt not found');

  setProgress('calling LLM', 40);

  const params = (task.parameters as AnyObj) || {};
  const modelName = str(params.model_name);
  const cfg: LlmConfig = {
    provider: str(modelCfg.provider),
    api_key: decrypt(str(modelCfg.api_key_encrypted)),
    api_base: modelCfg.api_base ? str(modelCfg.api_base) : null,
  };

  let promptContent = str(prompt.content);
  const constraints = arr(params.constraints).length ? (params.constraints as unknown[]) : [];
  if (Array.isArray(params.constraints) && params.constraints.length) {
    promptContent += '\n\n' + (params.constraints as string[]).join('\n');
  }

  // ── 第一轮：主提取 ──
  let result: AnyObj;
  try {
    result = await extractOntology(combinedText, promptContent, cfg, modelName);
  } catch (e) {
    return fail(`LLM 调用失败：${e instanceof Error ? e.message : String(e)}`);
  }

  // ── 置信度校准 ──
  result = calibrateConfidence(result);

  // ── 后处理校验 ──
  setProgress('validating output', 65);
  const validator = new PostHarnessValidator();
  const report = validator.validate(result);
  repos.extractionTasks.update(taskId, { validation_report: report.toDict() });
  if (report.hasFatal()) return fail(report.toSummary());

  // ── 第二轮：关系补全（稀疏或孤立点多时触发）──
  const entitiesExtracted = arr(result.entities);
  const relationsExtracted = arr(result.relations);
  const entityCount = entitiesExtracted.length;
  const relationCount = relationsExtracted.length;

  const entityNamesSet = new Set(entitiesExtracted.map((e) => str(e.name_cn)).filter(Boolean));
  const inRelation = new Set<string>();
  for (const r of relationsExtracted) {
    inRelation.add(str(r.source || r.source_entity));
    inRelation.add(str(r.target || r.target_entity));
  }
  let isolatedCount = 0;
  for (const n of entityNamesSet) {
    if (n && ![...inRelation].some((rn) => rn && (n.includes(rn) || rn.includes(n)))) isolatedCount++;
  }
  const sparse = relationCount < Math.max(5, entityCount * 0.4);
  const manyIsolated = isolatedCount > Math.max(2, entityCount * 0.3);

  if (entityCount >= 5 && (sparse || manyIsolated)) {
    setProgress('inferring relations', 75);
    const extraRels = await inferRelations(entitiesExtracted, relationsExtracted, combinedText, cfg, modelName);
    if (extraRels.length) {
      for (const r of extraRels) {
        const src = str(r.source);
        const tgt = str(r.target);
        const srcOk = entityNamesSet.has(src) || [...entityNamesSet].some((n) => n && (src.includes(n) || n.includes(src)));
        const tgtOk = entityNamesSet.has(tgt) || [...entityNamesSet].some((n) => n && (tgt.includes(n) || n.includes(tgt)));
        if (srcOk && tgtOk) (result.relations as AnyObj[]).push(r);
      }
      result = calibrateConfidence(result);
    }
  }

  setProgress('saving results', 85);

  // ── 清理已存在的重复项 ──
  dedupExisting(repos.entities, ontologyId, 'name_cn');
  dedupExisting(repos.logicRules, ontologyId, 'name_cn');
  dedupExisting(repos.actions, ontologyId, 'name_cn');

  // ── upsert 实体（按 name_cn）──
  const existingEntities = repos.entities.findAll({ ontology_id: ontologyId });
  const existingEntMap = new Map<string, AnyObj>(existingEntities.map((e) => [str(e.name_cn), e]));
  const entityNameToId = new Map<string, string>();
  for (const e of existingEntities) {
    entityNameToId.set(str(e.name_cn), str(e.id));
    if (e.name_en) entityNameToId.set(str(e.name_en), str(e.id));
  }

  for (const eData of arr(result.entities)) {
    const nameCn = str(eData.name_cn || eData.name);
    if (!nameCn) continue;
    let props = (eData.properties || eData.attributes || eData.attrs || {}) as AnyObj;
    if (typeof props !== 'object' || props === null || Array.isArray(props)) props = {};

    let eid: string;
    const existing = existingEntMap.get(nameCn);
    if (existing) {
      const patch: AnyObj = {};
      if (eData.type) patch.type = eData.type;
      if (eData.description) patch.description = eData.description;
      if (Object.keys(props).length) patch.properties = props;
      if (eData.name_en) patch.name_en = eData.name_en;
      patch.confidence = eData.confidence ?? existing.confidence;
      repos.entities.update(str(existing.id), patch);
      eid = str(existing.id);
    } else {
      eid = genId();
      const created = repos.entities.insert({
        id: eid,
        ontology_id: ontologyId,
        name_cn: nameCn,
        name_en: eData.name_en ?? null,
        type: eData.type ?? null,
        description: eData.description ?? null,
        properties: props,
        confidence: eData.confidence ?? 0.85,
      });
      existingEntMap.set(nameCn, created);
    }
    entityNameToId.set(nameCn, eid);
    if (eData.name_en) entityNameToId.set(str(eData.name_en), eid);
  }

  // ── upsert 关系（按 source_id, target_id, type）──
  const existingRels = repos.relations.findAll({ ontology_id: ontologyId });
  const existingRelSet = new Set(existingRels.map((r) => `${str(r.source_entity)}\u0000${str(r.target_entity)}\u0000${str(r.type)}`));
  for (const rel of arr(result.relations)) {
    const srcName = str(rel.source || rel.source_entity);
    const tgtName = str(rel.target || rel.target_entity);
    const srcId = fuzzyResolveEntity(srcName, entityNameToId);
    const tgtId = fuzzyResolveEntity(tgtName, entityNameToId);
    const relType = str(rel.type) || '关联';
    const key = `${srcId}\u0000${tgtId}\u0000${relType}`;
    if (srcId && tgtId && !existingRelSet.has(key)) {
      repos.relations.insert({
        id: genId(),
        ontology_id: ontologyId,
        source_entity: srcId,
        target_entity: tgtId,
        type: relType,
        confidence: rel.confidence ?? 0.85,
      });
      existingRelSet.add(key);
    }
  }

  // ── 关键词匹配辅助 ──
  const allEntityNames = arr(result.entities)
    .map((e) => str(e.name_cn || e.name))
    .filter(Boolean);
  const typeToEntities = new Map<string, string[]>();
  for (const e of arr(result.entities)) {
    const etype = str(e.type).toLowerCase();
    const ename = str(e.name_cn || e.name);
    if (ename) {
      const list = typeToEntities.get(etype) || [];
      list.push(ename);
      typeToEntities.set(etype, list);
    }
  }

  const matchEntities = (text: string, names: string[]): string[] => {
    if (!text) return [];
    const exact = names.filter((n) => n && text.includes(n));
    if (exact.length) return exact;
    const matched: string[] = [];
    for (const [etype, keywords] of Object.entries(TYPE_KEYWORDS)) {
      if (keywords.some((kw) => text.includes(kw))) matched.push(...(typeToEntities.get(etype) || []));
    }
    return [...new Set(matched)].slice(0, 6);
  };

  const matchLogicRules = (text: string, logicNameToId: Map<string, string>): string[] => {
    if (!text) return [];
    const textChars = new Set([...text].filter((c) => !STOP_CHARS.has(c)));
    const out: string[] = [];
    for (const [lname, lid] of logicNameToId.entries()) {
      const lchars = new Set([...lname].filter((c) => !STOP_CHARS.has(c)));
      let overlap = 0;
      for (const c of lchars) if (textChars.has(c)) overlap++;
      if (overlap >= 2) out.push(lid);
    }
    return out;
  };

  // ── upsert 逻辑规则（按 name_cn）──
  const existingRules = repos.logicRules.findAll({ ontology_id: ontologyId });
  const existingRuleMap = new Map<string, AnyObj>(existingRules.map((r) => [str(r.name_cn), r]));
  const logicNameToId = new Map<string, string>(existingRules.map((r) => [str(r.name_cn), str(r.id)]));

  for (const rData of arr(result.logic_rules)) {
    const nameCn = str(rData.name_cn || rData.name);
    if (!nameCn) continue;

    let llmLinked = Array.isArray(rData.linked_entities) ? (rData.linked_entities as string[]) : [];
    if (!llmLinked.length) {
      const combined = [nameCn, str(rData.formula), str(rData.description)].filter(Boolean).join(' ');
      llmLinked = matchEntities(combined, allEntityNames);
    }

    let rid: string;
    const existing = existingRuleMap.get(nameCn);
    if (existing) {
      const patch: AnyObj = {};
      if (rData.formula) patch.formula = rData.formula;
      if (rData.description) patch.description = rData.description;
      if (llmLinked.length) patch.linked_entities = llmLinked;
      patch.confidence = rData.confidence ?? existing.confidence;
      repos.logicRules.update(str(existing.id), patch);
      rid = str(existing.id);
    } else {
      rid = genId();
      const created = repos.logicRules.insert({
        id: rid,
        ontology_id: ontologyId,
        name_cn: nameCn,
        name_en: rData.name_en ?? null,
        description: rData.description ?? null,
        formula: rData.formula ?? null,
        confidence: rData.confidence ?? 0.85,
        linked_entities: llmLinked,
      });
      existingRuleMap.set(nameCn, created);
    }
    logicNameToId.set(nameCn, rid);
  }

  // ── upsert 动作（按 name_cn）──
  const existingActions = repos.actions.findAll({ ontology_id: ontologyId });
  const existingActionMap = new Map<string, AnyObj>(existingActions.map((a) => [str(a.name_cn), a]));

  for (const aData of arr(result.actions)) {
    const nameCn = str(aData.name_cn || aData.name);
    if (!nameCn) continue;

    let linkedEnts = Array.isArray(aData.linked_entities) ? (aData.linked_entities as string[]) : [];
    if (!linkedEnts.length) {
      const combined = [nameCn, str(aData.execution_rule), str(aData.description)].filter(Boolean).join(' ');
      linkedEnts = matchEntities(combined, allEntityNames);
    }

    const linkedLogicNames = Array.isArray(aData.linked_logic_names) ? (aData.linked_logic_names as string[]) : [];
    let linkedIds = linkedLogicNames.filter((n) => logicNameToId.has(n)).map((n) => logicNameToId.get(n) as string);
    for (const i of Array.isArray(aData.linked_logic_ids) ? (aData.linked_logic_ids as string[]) : []) {
      if (!linkedIds.includes(i)) linkedIds.push(i);
    }
    if (!linkedIds.length) {
      const actionText = [nameCn, str(aData.execution_rule), str(aData.description)].filter(Boolean).join(' ');
      linkedIds = matchLogicRules(actionText, logicNameToId);
    }

    const existing = existingActionMap.get(nameCn);
    if (existing) {
      const patch: AnyObj = {};
      if (aData.description) patch.description = aData.description;
      if (aData.execution_rule) patch.execution_rule = aData.execution_rule;
      if (aData.function_code) patch.function_code = aData.function_code;
      if (aData.name_en) patch.name_en = aData.name_en;
      if (linkedEnts.length) patch.linked_entities = linkedEnts;
      if (linkedIds.length) patch.linked_logic_ids = linkedIds;
      patch.confidence = aData.confidence ?? existing.confidence;
      repos.actions.update(str(existing.id), patch);
    } else {
      const created = repos.actions.insert({
        id: genId(),
        ontology_id: ontologyId,
        name_cn: nameCn,
        name_en: aData.name_en ?? null,
        description: aData.description ?? null,
        execution_rule: aData.execution_rule ?? null,
        function_code: aData.function_code ?? null,
        linked_entities: linkedEnts,
        linked_logic_ids: linkedIds,
        confidence: aData.confidence ?? 0.85,
      });
      existingActionMap.set(nameCn, created);
    }
  }

  // ── 收尾 ──
  repos.ontologyProjects.update(ontologyId, { status: 'created' });
  repos.extractionTasks.update(taskId, { status: 'completed', progress: { stage: 'done', pct: 100 } });
  log.ok(`抽取任务 ${taskId} 完成`);
  void constraints; // 保留以与原版语义对齐（约束已并入 promptContent）
}
