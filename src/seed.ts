/**
 * 初始化种子数据，对应原版 main.py 的 _seed_db()。
 * - 首次启动创建管理员账号
 * - 写入 8 条置信度规则（仅当 rules_config 为空）
 * - upsert 8 个内置 Prompt 模板（按 name）
 */
import { repos, genId } from './db/index.js';
import { hashPassword } from './lib/password.js';
import { config } from './config.js';
import { log } from './lib/logger.js';
import { BUILTIN_PROMPTS } from './builtin.js';

const CONFIDENCE_RULES: Array<[string, string, string, string]> = [
  ['confidence_entity_min', '0.5', '实体最低置信度', 'Entity min confidence'],
  ['confidence_logic_min', '0.6', '逻辑规则最低置信度', 'Logic rule min confidence'],
  ['confidence_action_min', '0.6', '动作最低置信度', 'Action min confidence'],
  ['confidence_relation_min', '0.5', '关系最低置信度', 'Relation min confidence'],
  ['confidence_high_threshold', '0.9', '高置信度阈值', 'High confidence threshold'],
  ['confidence_medium_threshold', '0.7', '中置信度阈值', 'Medium confidence threshold'],
  ['confidence_low_threshold', '0.5', '低置信度阈值', 'Low confidence threshold'],
  ['confidence_display_dashed_below', '0.7', '低于此值显示虚线边', 'Show dashed edge below threshold'],
];

export function runSeed(): void {
  // 1) 管理员
  let admin = repos.users.findOne({ role: 'admin' });
  if (!admin) {
    admin = repos.users.insert({
      id: genId(),
      username: config.firstAdminUser,
      email: `${config.firstAdminUser}@ontoprompt.local`,
      password_hash: hashPassword(config.firstAdminPassword),
      role: 'admin',
    });
    log.ok(`已创建管理员账号：${config.firstAdminUser}`);
  }

  // 2) 置信度规则
  if (repos.rulesConfig.count() === 0) {
    for (const [key, val, labelCn, labelEn] of CONFIDENCE_RULES) {
      repos.rulesConfig.insert({
        id: genId(),
        rule_key: key,
        rule_value: val,
        rule_label_cn: labelCn,
        rule_label_en: labelEn,
      });
    }
    log.ok(`已写入 ${CONFIDENCE_RULES.length} 条置信度规则`);
  }

  // 3) 内置 Prompt（upsert by name）
  if (admin) {
    let inserted = 0;
    for (const p of BUILTIN_PROMPTS) {
      const existing = repos.prompts.findOne({ name: p.name });
      if (existing) {
        repos.prompts.update(String(existing.id), { content: p.content, domain: p.domain });
      } else {
        repos.prompts.insert({
          id: genId(),
          name: p.name,
          domain: p.domain,
          content: p.content,
          version: 'v1.0',
          created_by: String(admin.id),
        });
        inserted++;
      }
    }
    if (inserted) log.ok(`已写入 ${inserted} 个内置 Prompt 模板`);
  }
}
