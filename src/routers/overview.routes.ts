/** 概览统计路由，对应原版 app/routers/overview.py。前缀 /api/v1/overview */
import { Router } from 'express';
import { asyncHandler } from '../lib/async-handler.js';
import { ok } from '../lib/respond.js';
import { repos, getDb } from '../db/index.js';
import { requireUser } from '../middleware/auth.js';

export const overviewRouter = Router();

overviewRouter.use(requireUser);

overviewRouter.get(
  '/stats',
  asyncHandler(async (_req, res) => {
    const db = getDb();

    // 最近 6 个本体（按更新时间倒序）+ 各自的实体/逻辑/动作数量
    const recent = repos.ontologyProjects.findAll({}, { orderBy: 'updated_at DESC', limit: 6 });
    const recentList = recent.map((o) => {
      const oid = String(o.id);
      return {
        id: o.id,
        name: o.name,
        domain: o.domain,
        status: o.status,
        entity_count: repos.entities.count({ ontology_id: oid }),
        logic_count: repos.logicRules.count({ ontology_id: oid }),
        action_count: repos.actions.count({ ontology_id: oid }),
        updated_at: o.updated_at ?? null,
      };
    });

    // 领域分布
    const domainCounts: Record<string, number> = {};
    for (const row of db.prepare('SELECT domain, COUNT(id) AS n FROM ontology_projects GROUP BY domain').all()) {
      if (row.domain) domainCounts[String(row.domain)] = Number(row.n);
    }

    // 状态分布
    const statusCounts: Record<string, number> = {};
    for (const row of db.prepare('SELECT status, COUNT(id) AS n FROM ontology_projects GROUP BY status').all()) {
      if (row.status) statusCounts[String(row.status)] = Number(row.n);
    }

    ok(
      res,
      {
        ontology_count: repos.ontologyProjects.count(),
        entity_count: repos.entities.count(),
        logic_count: repos.logicRules.count(),
        action_count: repos.actions.count(),
        recent_ontologies: recentList,
        domain_counts: domainCounts,
        status_counts: statusCounts,
      },
      'ok',
    );
  }),
);
