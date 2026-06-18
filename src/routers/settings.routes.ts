/** 置信度规则配置，对应原版 app/routers/settings.py。前缀 /api/v1/settings */
import { Router } from 'express';
import { asyncHandler } from '../lib/async-handler.js';
import { ok, message } from '../lib/respond.js';
import { repos } from '../db/index.js';
import { requireUser } from '../middleware/auth.js';
import { RuleUpdateList } from '../schemas.js';

export const settingsRouter = Router();
settingsRouter.use(requireUser);

settingsRouter.get(
  '/rules',
  asyncHandler(async (_req, res) => {
    const rules = repos.rulesConfig.findAll({}, { orderBy: 'rule_key' });
    ok(
      res,
      rules.map((r) => ({
        id: r.id,
        rule_key: r.rule_key,
        rule_value: r.rule_value,
        rule_label_cn: r.rule_label_cn,
        rule_label_en: r.rule_label_en,
        editable: r.editable,
      })),
    );
  }),
);

settingsRouter.put(
  '/rules',
  asyncHandler(async (req, res) => {
    const updates = RuleUpdateList.parse(req.body);
    for (const u of updates) {
      // 仅可编辑项允许修改（对应原版 filter(editable == True)）
      const rule = repos.rulesConfig.findOne({ rule_key: u.rule_key, editable: 1 });
      if (rule) repos.rulesConfig.update(String(rule.id), { rule_value: u.rule_value });
    }
    message(res, 'Rules updated');
  }),
);
