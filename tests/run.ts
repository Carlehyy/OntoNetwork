/**
 * 端到端自测（跨平台，Windows/macOS/Linux 通用）。
 * 运行：npm test
 *
 * 做法：用一个独立的临时数据库启动后端（进程内），并起一个本地 mock LLM，
 * 然后用 fetch 走真实 HTTP 把主要功能跑一遍，包括抽取流水线的 happy path。
 * 不依赖 curl / bash / 真实大模型。
 */
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';

// ── 用临时数据库，避免污染正式库；必须在导入应用模块之前设置好环境变量 ──
const TEST_DB = path.join(os.tmpdir(), `ontoprompt-test-${Date.now()}.db`);
process.env.DATABASE_FILE = TEST_DB;
process.env.UPLOADS_DIR = path.join(os.tmpdir(), `ontoprompt-test-uploads-${Date.now()}`);
process.env.FIRST_ADMIN_USER = 'admin';
process.env.FIRST_ADMIN_PASSWORD = 'changeme123';
process.env.NODE_ENV = 'test';

// 抑制实验性 SQLite 告警
const _emit = process.emitWarning.bind(process) as (...a: unknown[]) => void;
process.emitWarning = ((w: unknown, ...r: unknown[]) => {
  const m = typeof w === 'string' ? w : (w as Error)?.message;
  if (m && (m.includes('SQLite is an experimental feature') || m.includes('punycode'))) return;
  _emit(w, ...r);
}) as typeof process.emitWarning;

let pass = 0;
let fail = 0;
const failures: string[] = [];
function chk(actual: unknown, expected: unknown, label: string): void {
  if (String(actual) === String(expected)) {
    pass++;
    console.log(`  \x1b[32m✓\x1b[0m ${label}`);
  } else {
    fail++;
    failures.push(label);
    console.log(`  \x1b[31m✗\x1b[0m ${label} （期望 '${expected}' 实得 '${actual}'）`);
  }
}
function ok(cond: boolean, label: string): void {
  chk(cond ? 'y' : 'n', 'y', label);
}

const CANNED_ONTOLOGY = {
  entities: [
    { name_cn: '供应商A', name_en: 'SupplierA', type: 'Supplier', description: '主要供应商', properties: { 评级: 'S' }, confidence: 0.95 },
    { name_cn: '原材料X', name_en: 'MaterialX', type: 'Material', description: '关键原料', properties: { 单位: 'kg' }, confidence: 0.9 },
    { name_cn: '仓库1', name_en: 'Warehouse1', type: 'Warehouse', description: '中心仓', properties: { 容量: '1000' }, confidence: 0.9 },
  ],
  relations: [
    { source: '供应商A', target: '原材料X', type: 'supply', confidence: 0.9 },
    { source: '仓库1', target: '原材料X', type: 'stores', confidence: 0.85 },
  ],
  logic_rules: [
    { name_cn: '安全库存规则', name_en: 'SafetyStock', formula: 'IF 库存 < 安全库存 THEN 补货', description: '低于安全库存触发补货', confidence: 0.9, linked_entities: ['原材料X', '仓库1'] },
  ],
  actions: [
    { name_cn: '触发采购', name_en: 'TriggerPurchase', execution_rule: '库存不足时创建采购单', description: '自动采购', confidence: 0.9, linked_entities: ['原材料X'], linked_logic_names: ['安全库存规则'], function_code: "def trigger_purchase(context: dict) -> dict:\n    return {'status': 'ok'}" },
  ],
};

function startMockLlm(): Promise<{ url: string; close: () => void }> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let b = '';
      req.on('data', (c) => (b += c));
      req.on('end', () => {
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            id: 'mock',
            object: 'chat.completion',
            choices: [{ index: 0, message: { role: 'assistant', content: JSON.stringify(CANNED_ONTOLOGY) }, finish_reason: 'stop' }],
            usage: {},
          }),
        );
      });
    });
    server.listen(0, () => {
      const port = (server.address() as AddressInfo).port;
      resolve({ url: `http://127.0.0.1:${port}/v1`, close: () => server.close() });
    });
  });
}

async function main(): Promise<void> {
  try {
    fs.unlinkSync(TEST_DB);
  } catch {
    /* ignore */
  }

  const { initDatabase } = await import('../src/db/index.js');
  const { runSeed } = await import('../src/seed.js');
  const { createApp } = await import('../src/app.js');

  await initDatabase();
  runSeed();

  const mock = await startMockLlm();
  const app = createApp();
  const server = app.listen(0);
  await new Promise<void>((r) => server.once('listening', () => r()));
  const port = (server.address() as AddressInfo).port;
  const B = `http://127.0.0.1:${port}/api/v1`;

  let token = '';
  const authHeaders = (): Record<string, string> => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${token}` });

  // 原始 Response（用于检查状态码 / 读取非 JSON 内容）
  const raw = (p: string, init: RequestInit = {}, auth = true): Promise<Response> =>
    fetch(`${B}${p}`, { ...init, headers: { ...(auth ? authHeaders() : {}), ...((init.headers as Record<string, string>) || {}) } });
  // 解析后的 JSON 主体（测试里按 any 使用，免去逐字段断言）
  const jget = async (p: string, auth = true): Promise<any> => (await raw(p, {}, auth)).json();
  const jpost = async (p: string, body: unknown, auth = true): Promise<any> =>
    (await raw(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, auth)).json();

  try {
    console.log('== 认证 ==');
    ok((await raw('/ontologies', {}, false)).status === 403, '未登录访问受保护接口返回 403');
    const login = await jpost('/auth/login', { username: 'admin', password: 'changeme123' }, false);
    token = login.data.access_token;
    ok(!!token, '登录获取 token');
    const profile = await jget('/auth/profile');
    chk(profile.data.role, 'admin', 'profile 返回管理员');
    ok((await raw('/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: 'bad' }) }, false)).status === 401, '错误密码返回 401');

    console.log('== 本体 ==');
    const oid = (await jpost('/ontologies', { name: '抽取测试', domain: '供应链' })).data.id;
    ok(!!oid, '创建本体');
    const dup = await jpost('/ontologies', { name: '抽取测试', domain: '供应链' });
    chk(dup.detail.error, 'DUPLICATE_NAME', '重名本体返回 DUPLICATE_NAME');
    ok((await raw('/ontologies', { method: 'POST', body: JSON.stringify({ name: 'X', domain: '不存在' }) })).status === 422, '非法 domain 返回 422');

    console.log('== 实体 / 关系 ==');
    const e1 = (await jpost(`/ontologies/${oid}/entities`, { name_cn: '供应商A', type: 'Supplier', properties: { 评级: 'S' } })).data;
    chk(e1.properties.评级, 'S', '实体 JSON 属性正确往返');
    const e2 = (await jpost(`/ontologies/${oid}/entities`, { name_cn: '原材料X', type: 'Material' })).data;
    const rel = await jpost(`/ontologies/${oid}/graph/relations`, { source_entity: e1.id, target_entity: e2.id, type: 'supply' });
    ok(!!rel.data.id, '创建关系');
    const graph = await jget(`/ontologies/${oid}/graph`);
    chk(graph.data.nodes.length, 2, '图谱节点=2');
    chk(graph.data.edges.length, 1, '图谱边=1');

    console.log('== 导出（无需鉴权，支持浏览器直接下载）==');
    for (const fmt of ['json', 'yaml', 'csv', 'ttl', 'html']) {
      const r = await fetch(`${B}/ontologies/${oid}/export?format=${fmt}`);
      const cd = r.headers.get('content-disposition') || '';
      const text = await r.text();
      ok(r.status === 200 && cd.includes(`ontology_${oid}.${fmt}`) && text.length > 0, `导出 ${fmt}`);
    }

    console.log('== Prompt / 设置 ==');
    chk((await jget('/prompts/templates')).data.length, 8, '内置模板=8');
    chk((await jget('/settings/rules')).data.length, 8, '置信度规则=8');

    console.log('== 模型配置 ==');
    const mid = (await jpost('/models', { name: 'mock', provider: 'openai', api_key: 'sk-mock', api_base: mock.url, models: ['mock-model'] })).data.id;
    const mShown = await (await raw(`/models/${mid}`)).text();
    ok(!mShown.includes('api_key_encrypted'), '模型响应不泄露密文 Key');

    console.log('== 抽取流水线（happy path，mock LLM）==');
    const pid = (await jget('/prompts/by-domain/供应链')).data[0].id;
    const fd = new FormData();
    fd.append('file', new Blob(['供应商A 供应 原材料X；仓库1 存储 原材料X；库存不足触发采购。'], { type: 'text/plain' }), 'src.txt');
    await fetch(`${B}/ontologies/${oid}/files`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd });

    const tid = (await jpost(`/ontologies/${oid}/execute`, { prompt_id: pid, model_id: mid, model_name: 'mock-model' })).data.task_id;
    let st = '';
    for (let i = 0; i < 40; i++) {
      const s = await jget(`/ontologies/${oid}/execute/status?task_id=${tid}`);
      st = s.data.status;
      if (st === 'completed' || st === 'failed') {
        if (st === 'failed') console.log('    失败原因:', s.data.error);
        break;
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    chk(st, 'completed', '抽取任务完成');
    chk((await jget(`/ontologies/${oid}/entities`)).data.length, 3, '抽取出 3 个实体');
    chk((await jget(`/ontologies/${oid}/logic`)).data.length, 1, '抽取出 1 条逻辑规则');
    const actions = (await jget(`/ontologies/${oid}/actions`)).data;
    chk(actions.length, 1, '抽取出 1 个动作');
    chk(actions[0].linked_logic_ids.length, 1, '动作经 name 关联到逻辑规则 ID');
    chk((await jget(`/ontologies/${oid}/graph`)).data.edges.length, 2, '关系按实体 ID 解析（2 条边）');
    chk((await jget(`/ontologies/${oid}`)).data.status, 'created', '本体状态→created');

    const tid2 = (await jpost(`/ontologies/${oid}/execute`, { prompt_id: pid, model_id: mid, model_name: 'mock-model' })).data.task_id;
    for (let i = 0; i < 40; i++) {
      const s = await jget(`/ontologies/${oid}/execute/status?task_id=${tid2}`);
      if (s.data.status === 'completed' || s.data.status === 'failed') break;
      await new Promise((r) => setTimeout(r, 250));
    }
    chk((await jget(`/ontologies/${oid}/entities`)).data.length, 3, '二次抽取去重（仍为 3 实体）');

    console.log('== 删除级联 ==');
    ok((await raw(`/ontologies/${oid}`, { method: 'DELETE' })).status === 204, '删除本体返回 204');
    ok((await raw(`/ontologies/${oid}`)).status === 404, '删除后查询返回 404');
  } finally {
    server.close();
    mock.close();
    try {
      fs.unlinkSync(TEST_DB);
    } catch {
      /* ignore */
    }
    try {
      fs.rmSync(process.env.UPLOADS_DIR as string, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }

  console.log(`\n================ 自测结果：通过 ${pass} / 失败 ${fail} ================`);
  if (fail > 0) {
    console.log('失败项：', failures.join('；'));
    process.exit(1);
  }
  process.exit(0);
}

void main();
