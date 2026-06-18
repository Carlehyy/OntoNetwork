/**
 * 本体导出，对应原版 app/services/export_service.py。
 * 支持 json / yaml / csv / ttl / html 五种格式。
 *
 * 其中 Turtle(ttl) 原版依赖 Python 的 rdflib；这里**自行实现**一个轻量 Turtle 序列化器
 * （零第三方依赖），输出与原版同构的 OWL 本体：Ontology 声明 + 每个实体一个 owl:Class，
 * 带中/英文 rdfs:label 与 rdfs:comment。
 */
import yaml from 'js-yaml';
import { repos } from '../db/index.js';
import { httpError } from '../lib/errors.js';

type AnyObj = Record<string, unknown>;

function collect(ontologyId: string) {
  const project = repos.ontologyProjects.findById(ontologyId);
  if (!project) throw httpError.notFound('Ontology not found');
  return {
    project,
    entities: repos.entities.findAll({ ontology_id: ontologyId }),
    logicRules: repos.logicRules.findAll({ ontology_id: ontologyId }),
    actions: repos.actions.findAll({ ontology_id: ontologyId }),
    relations: repos.relations.findAll({ ontology_id: ontologyId }),
  };
}

function s(v: unknown): string {
  return v == null ? '' : String(v);
}

export function exportJson(ontologyId: string): string {
  const d = collect(ontologyId);
  const p = d.project;
  return JSON.stringify(
    {
      ontology: { id: p.id, name: p.name, domain: p.domain, version: p.version },
      entities: d.entities.map((e) => ({
        id: e.id,
        name_cn: e.name_cn,
        name_en: e.name_en,
        type: e.type,
        description: e.description,
        confidence: e.confidence,
      })),
      logic_rules: d.logicRules.map((r) => ({
        id: r.id,
        name_cn: r.name_cn,
        formula: r.formula,
        confidence: r.confidence,
      })),
      actions: d.actions.map((a) => ({ id: a.id, name_cn: a.name_cn, execution_rule: a.execution_rule })),
      relations: d.relations.map((r) => ({ source: r.source_entity, target: r.target_entity, type: r.type })),
    },
    null,
    2,
  );
}

export function exportYaml(ontologyId: string): string {
  const data = JSON.parse(exportJson(ontologyId)) as AnyObj;
  return yaml.dump(data, { noRefs: true, lineWidth: -1 });
}

/** CSV 字段转义：含逗号/引号/换行时用双引号包裹并转义内部引号 */
function csvField(v: unknown): string {
  const str = s(v);
  if (/[",\n\r]/.test(str)) return '"' + str.replace(/"/g, '""') + '"';
  return str;
}

export function exportCsv(ontologyId: string): string {
  const d = collect(ontologyId);
  const rows: string[] = [];
  rows.push(['type', 'id', 'name_cn', 'name_en', 'description', 'confidence'].join(','));
  for (const e of d.entities) {
    rows.push(['entity', e.id, e.name_cn, e.name_en, e.description, e.confidence].map(csvField).join(','));
  }
  for (const r of d.logicRules) {
    rows.push(['logic_rule', r.id, r.name_cn, r.name_en, r.description, r.confidence].map(csvField).join(','));
  }
  for (const a of d.actions) {
    rows.push(['action', a.id, a.name_cn, a.name_en, a.description, a.confidence].map(csvField).join(','));
  }
  return rows.join('\r\n') + '\r\n';
}

/** 转义 Turtle 字符串字面量 */
function ttlEscape(str: string): string {
  return str
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t');
}

/** 本地名：把空白替换为下划线（与原版 rdflib 前的处理一致）*/
function localName(str: string): string {
  return str.replace(/\s+/g, '_');
}

export function exportTtl(ontologyId: string): string {
  const d = collect(ontologyId);
  const p = d.project;
  const base = `http://ontoprompt.local/ontologies/${ontologyId}#`;
  const lines: string[] = [
    `@prefix onto: <${base}> .`,
    '@prefix owl: <http://www.w3.org/2002/07/owl#> .',
    '@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .',
    '@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .',
    '',
    `onto:${localName(s(p.name))} a owl:Ontology .`,
    '',
  ];

  for (const e of d.entities) {
    const cls = localName(e.name_en ? s(e.name_en) : s(e.name_cn));
    const parts: string[] = [`onto:${cls} a owl:Class`];
    parts.push(`    rdfs:label "${ttlEscape(s(e.name_cn))}"@zh`);
    if (e.name_en) parts.push(`    rdfs:label "${ttlEscape(s(e.name_en))}"@en`);
    if (e.description) parts.push(`    rdfs:comment "${ttlEscape(s(e.description))}"`);
    lines.push(parts.join(' ;\n') + ' .');
    lines.push('');
  }

  return lines.join('\n');
}

function htmlEscape(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function exportHtml(ontologyId: string): string {
  const d = collect(ontologyId);
  const p = d.project;
  let rows = '';
  for (const e of d.entities) {
    rows += `<tr><td>Entity</td><td>${htmlEscape(s(e.name_cn))}</td><td>${htmlEscape(s(e.name_en))}</td><td>${s(e.confidence)}</td></tr>`;
  }
  for (const r of d.logicRules) {
    rows += `<tr><td>Logic</td><td>${htmlEscape(s(r.name_cn))}</td><td>${htmlEscape(s(r.name_en))}</td><td>${s(r.confidence)}</td></tr>`;
  }
  for (const a of d.actions) {
    rows += `<tr><td>Action</td><td>${htmlEscape(s(a.name_cn))}</td><td>${htmlEscape(s(a.name_en))}</td><td>${s(a.confidence)}</td></tr>`;
  }
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${htmlEscape(s(p.name))}</title>
<style>body{font-family:sans-serif;padding:2rem}table{border-collapse:collapse;width:100%}
th,td{border:1px solid #ddd;padding:8px;text-align:left}th{background:#f5f5f5}</style></head>
<body><h1>${htmlEscape(s(p.name))}</h1><p>Domain: ${htmlEscape(s(p.domain))} | Version: ${htmlEscape(s(p.version))}</p>
<table><thead><tr><th>类型</th><th>中文名</th><th>英文名</th><th>置信度</th></tr></thead>
<tbody>${rows}</tbody></table></body></html>`;
}

export const EXPORT_FORMATS: Record<string, { contentType: string; ext: string; fn: (id: string) => string }> = {
  json: { contentType: 'application/json', ext: 'json', fn: exportJson },
  yaml: { contentType: 'application/x-yaml', ext: 'yaml', fn: exportYaml },
  csv: { contentType: 'text/csv', ext: 'csv', fn: exportCsv },
  ttl: { contentType: 'text/turtle', ext: 'ttl', fn: exportTtl },
  html: { contentType: 'text/html', ext: 'html', fn: exportHtml },
};
