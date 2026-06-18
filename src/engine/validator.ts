/**
 * 后处理校验器，对应原版 app/engine/post_harness/validator.py。
 * 对 LLM 输出做结构 / 字段 / 引用完整性 / 去重 / 类型白名单 / 语义引用校验。
 *
 * 唯一与原版的差异：原版用 Python 的 ast.parse 校验 function_code 的 Python 语法；
 * 在 Node 端无法解析 Python，这里改为"括号是否配平"这一语言无关的启发式检查
 * （能捕获 LLM 截断输出等常见错误），其余逻辑与原版完全一致。
 */

export type Severity = 'fatal' | 'error' | 'warning' | 'info';

export interface ValidationIssue {
  severity: Severity;
  code: string;
  message: string;
  location?: Record<string, unknown>;
}

type AnyObj = Record<string, unknown>;

function isObj(v: unknown): v is AnyObj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function asArray(v: unknown): AnyObj[] {
  return Array.isArray(v) ? (v.filter(isObj) as AnyObj[]) : [];
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : v == null ? '' : String(v);
}

export class ValidationReport {
  issues: ValidationIssue[] = [];

  add(severity: Severity, code: string, message: string, location?: Record<string, unknown>): void {
    this.issues.push({ severity, code, message, location });
  }

  hasFatal(): boolean {
    return this.issues.some((i) => i.severity === 'fatal');
  }

  hasErrors(): boolean {
    return this.issues.some((i) => i.severity === 'error');
  }

  toDict(): AnyObj {
    const bySeverity: Record<string, AnyObj[]> = {};
    for (const issue of this.issues) {
      const entry: AnyObj = { code: issue.code, message: issue.message };
      if (issue.location) entry.location = issue.location;
      (bySeverity[issue.severity] ||= []).push(entry);
    }
    return {
      has_fatal: this.hasFatal(),
      has_errors: this.hasErrors(),
      total_issues: this.issues.length,
      by_severity: bySeverity,
    };
  }

  toSummary(): string {
    const fatals = this.issues.filter((i) => i.severity === 'fatal');
    const errors = this.issues.filter((i) => i.severity === 'error');
    if (fatals.length) return `[FATAL] ${fatals[0].message}`;
    if (errors.length) {
      const msgs = errors.slice(0, 3).map((i) => i.message).join('；');
      const suffix = errors.length > 3 ? `（共 ${errors.length} 个错误）` : '';
      return msgs + suffix;
    }
    return '校验通过';
  }
}

const DEFAULT_ALLOWED_TYPES = new Set<string>([
  'Supplier', 'Product', 'Material', 'Warehouse', 'Document',
  'Category', 'Process', 'ProductionLine', 'PurchasingOrder',
  'CustomerOrder', 'Organization', 'Facility', 'Concept',
  'Disease', 'Drug', 'Symptom', 'Treatment',
  'Asset', 'Liability', 'Revenue', 'Expense',
  'Subject', 'Right', 'Obligation',
  'Course', 'Knowledge', 'Skill',
]);

/** 括号配平检查：捕获截断 / 明显损坏的代码（替代原版的 Python 语法解析）*/
export function bracketsBalanced(code: string): boolean {
  const pairs: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
  const opens = new Set(['(', '[', '{']);
  const stack: string[] = [];
  let inStr: string | null = null;
  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    if (inStr) {
      if (ch === inStr && code[i - 1] !== '\\') inStr = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inStr = ch;
      continue;
    }
    if (opens.has(ch)) stack.push(ch);
    else if (ch in pairs) {
      if (stack.pop() !== pairs[ch]) return false;
    }
  }
  return stack.length === 0 && inStr === null;
}

export class PostHarnessValidator {
  validate(data: unknown, allowedTypes: Set<string> = DEFAULT_ALLOWED_TYPES): ValidationReport {
    const report = new ValidationReport();
    this.structureCheck(data, report);
    if (report.hasFatal()) return report;
    const d = data as AnyObj;
    this.fieldCheck(d, report);
    this.referenceCheck(d, report);
    this.dedupCheck(d, report);
    this.typeCheck(d, report, allowedTypes);
    this.syntaxCheck(d, report);
    this.linkedRefCheck(d, report);
    return report;
  }

  // 1. 结构
  private structureCheck(data: unknown, report: ValidationReport): void {
    if (!isObj(data)) {
      report.add('fatal', 'INVALID_STRUCTURE', 'LLM 输出不是合法的 JSON 对象');
      return;
    }
    const entities = (data as AnyObj).entities;
    if (!Array.isArray(entities)) {
      report.add('fatal', 'MISSING_ENTITIES', '缺少 entities 字段或类型错误（应为数组）');
      return;
    }
    if (entities.length === 0) {
      report.add('fatal', 'EMPTY_ENTITIES', 'entities 数组为空，LLM 未提取到任何实体，建议检查 Prompt 或文档内容');
    }
    for (const fieldName of ['relations', 'logic_rules', 'actions']) {
      const val = (data as AnyObj)[fieldName];
      if (val !== undefined && val !== null && !Array.isArray(val)) {
        report.add('error', `INVALID_${fieldName.toUpperCase()}`, `${fieldName} 字段类型错误，应为数组`);
      }
    }
  }

  // 2. 必填字段
  private fieldCheck(data: AnyObj, report: ValidationReport): void {
    asArray(data.entities).forEach((e, i) => {
      const name = str(e.name_cn) || `#${i}`;
      if (!e.name_cn) report.add('error', 'ENTITY_MISSING_NAME', `实体 #${i} 缺少 name_cn`, { index: i });
      if (!e.type) report.add('error', 'ENTITY_MISSING_TYPE', `实体「${name}」缺少 type`, { name });
      const props = isObj(e.properties) ? e.properties : {};
      if (Object.keys(props).length === 0) {
        report.add('warning', 'ENTITY_MISSING_PROPS', `实体「${name}」的 properties 为空`, { name });
      }
    });

    asArray(data.relations).forEach((r, i) => {
      for (const fn of ['source', 'target', 'type']) {
        if (!r[fn]) report.add('error', `RELATION_MISSING_${fn.toUpperCase()}`, `关系 #${i} 缺少 ${fn}`, { index: i });
      }
    });

    asArray(data.logic_rules).forEach((rule, i) => {
      if (!rule.name_cn) report.add('error', 'LOGIC_MISSING_NAME', `逻辑规则 #${i} 缺少 name_cn`, { index: i });
      const linked = Array.isArray(rule.linked_entities) ? rule.linked_entities : [];
      if (linked.length === 0) {
        const name = str(rule.name_cn) || `#${i}`;
        report.add('warning', 'LOGIC_NO_LINKED_ENTITIES', `逻辑规则「${name}」的 linked_entities 为空，双向关联将缺失`, { name });
      }
    });

    asArray(data.actions).forEach((action, i) => {
      const name = str(action.name_cn) || `#${i}`;
      if (!action.name_cn) report.add('error', 'ACTION_MISSING_NAME', `动作 #${i} 缺少 name_cn`, { index: i });
      const hasLogic =
        (Array.isArray(action.linked_logic_names) && action.linked_logic_names.length > 0) ||
        (Array.isArray(action.linked_logic_ids) && action.linked_logic_ids.length > 0);
      if (!hasLogic) report.add('warning', 'ACTION_NO_LOGIC_LINK', `动作「${name}」未关联任何逻辑规则`, { name });
      if (!action.function_code) report.add('warning', 'ACTION_NO_CODE', `动作「${name}」缺少 function_code`, { name });
    });
  }

  // 3. 引用完整性
  private referenceCheck(data: AnyObj, report: ValidationReport): void {
    const entityNames = new Set(asArray(data.entities).map((e) => str(e.name_cn)).filter(Boolean));
    asArray(data.relations).forEach((r, i) => {
      for (const fieldName of ['source', 'target']) {
        const val = str(r[fieldName]);
        if (val && !entityNames.has(val)) {
          report.add('error', `BROKEN_REF_${fieldName.toUpperCase()}`, `关系 #${i} 的 ${fieldName}「${val}」不存在于 entities`, { index: i, missing: val });
        }
      }
    });
  }

  // 4. 去重（就地修改 data）
  private dedupCheck(data: AnyObj, report: ValidationReport): void {
    const seenEnts = new Set<string>();
    const newEnts: AnyObj[] = [];
    for (const e of asArray(data.entities)) {
      const key = `${str(e.name_cn)}\u0000${str(e.type)}`;
      if (seenEnts.has(key)) {
        report.add('warning', 'ENTITY_DUPLICATE', `实体「${str(e.name_cn)}」(type=${str(e.type)}) 重复，自动保留第一条`, { name_cn: e.name_cn, type: e.type });
      } else {
        seenEnts.add(key);
        newEnts.push(e);
      }
    }
    data.entities = newEnts;

    const seenRels = new Set<string>();
    const newRels: AnyObj[] = [];
    for (const r of asArray(data.relations)) {
      const key = `${str(r.source)}\u0000${str(r.type)}\u0000${str(r.target)}`;
      if (seenRels.has(key)) {
        report.add('warning', 'RELATION_DUPLICATE', `关系 (${str(r.source)})-[${str(r.type)}]→(${str(r.target)}) 重复，自动去重`);
      } else {
        seenRels.add(key);
        newRels.push(r);
      }
    }
    data.relations = newRels;
  }

  // 6. function_code 语法（括号配平启发式，替代原版 Python ast.parse）
  private syntaxCheck(data: AnyObj, report: ValidationReport): void {
    for (const action of asArray(data.actions)) {
      const code = str(action.function_code).trim();
      const name = str(action.name_cn) || '?';
      if (!code) continue;
      if (!bracketsBalanced(code)) {
        report.add('error', 'ACTION_SYNTAX_ERROR', `动作「${name}」的 function_code 疑似不完整或括号不配平（可能是输出被截断）`, { name });
      }
    }
  }

  // 7. 语义引用完整性
  private linkedRefCheck(data: AnyObj, report: ValidationReport): void {
    const entityNames = new Set(asArray(data.entities).map((e) => str(e.name_cn)).filter(Boolean));
    const logicNames = new Set(asArray(data.logic_rules).map((r) => str(r.name_cn)).filter(Boolean));

    for (const rule of asArray(data.logic_rules)) {
      const rname = str(rule.name_cn) || '?';
      const linked = Array.isArray(rule.linked_entities) ? rule.linked_entities : [];
      for (const ent of linked) {
        const e = str(ent);
        if (e && !entityNames.has(e)) {
          report.add('warning', 'LOGIC_BROKEN_ENTITY_REF', `逻辑规则「${rname}」的 linked_entities 中「${e}」不存在于 entities`, { rule: rname, missing: e });
        }
      }
    }

    for (const action of asArray(data.actions)) {
      const aname = str(action.name_cn) || '?';
      const linkedEnts = Array.isArray(action.linked_entities) ? action.linked_entities : [];
      for (const ent of linkedEnts) {
        const e = str(ent);
        if (e && !entityNames.has(e)) {
          report.add('warning', 'ACTION_BROKEN_ENTITY_REF', `动作「${aname}」的 linked_entities 中「${e}」不存在于 entities`, { action: aname, missing: e });
        }
      }
      const linkedLogic = Array.isArray(action.linked_logic_names) ? action.linked_logic_names : [];
      for (const lname of linkedLogic) {
        const l = str(lname);
        if (l && !logicNames.has(l)) {
          report.add('warning', 'ACTION_BROKEN_LOGIC_REF', `动作「${aname}」的 linked_logic_names 中「${l}」不存在于 logic_rules`, { action: aname, missing: l });
        }
      }
    }
  }

  // 5. 类型白名单
  private typeCheck(data: AnyObj, report: ValidationReport, allowedTypes: Set<string>): void {
    let customCount = 0;
    const ents = asArray(data.entities);
    const total = ents.length;
    for (const e of ents) {
      const etype = str(e.type);
      if (etype && !allowedTypes.has(etype)) {
        customCount += 1;
        report.add('info', 'UNKNOWN_ENTITY_TYPE', `实体「${str(e.name_cn) || '?'}」的 type「${etype}」不在预设白名单`, { name_cn: e.name_cn, type: etype });
      }
    }
    if (total > 0 && customCount / total > 0.5) {
      report.add('warning', 'HIGH_CUSTOM_TYPE_RATIO', `${customCount}/${total} 个实体使用了非预设 type，建议更新 Prompt 的类型定义`);
    }
  }
}
