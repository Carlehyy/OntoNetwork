/**
 * Express 应用装配，对应原版 main.py 的 FastAPI app + 路由挂载。
 * 路由前缀与原版完全一致，保证前端 REST 契约不变。
 */
import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { notFoundHandler, errorHandler } from './middleware/error-handler.js';

import { authRouter } from './routers/auth.routes.js';
import { usersRouter } from './routers/users.routes.js';
import { overviewRouter } from './routers/overview.routes.js';
import { ontologiesRouter } from './routers/ontologies.routes.js';
import { filesRouter } from './routers/files.routes.js';
import { entitiesRouter } from './routers/entities.routes.js';
import { logicRouter } from './routers/logic.routes.js';
import { actionsRouter } from './routers/actions.routes.js';
import { extractionRouter } from './routers/extraction.routes.js';
import { graphRouter } from './routers/graph.routes.js';
import { exportRouter } from './routers/export.routes.js';
import { promptsRouter } from './routers/prompts.routes.js';
import { modelsRouter } from './routers/models.routes.js';
import { settingsRouter } from './routers/settings.routes.js';

export function createApp(): express.Express {
  const app = express();

  app.use(
    cors({
      origin: config.corsOrigins,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    }),
  );
  app.use(express.json({ limit: '5mb' }));

  // 健康检查
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  const P = '/api/v1';
  // 嵌套资源（带 :ontology_id）先挂载
  app.use(`${P}/ontologies/:ontology_id/files`, filesRouter);
  app.use(`${P}/ontologies/:ontology_id/entities`, entitiesRouter);
  app.use(`${P}/ontologies/:ontology_id/logic`, logicRouter);
  app.use(`${P}/ontologies/:ontology_id/actions`, actionsRouter);
  app.use(`${P}/ontologies/:ontology_id/execute`, extractionRouter);
  app.use(`${P}/ontologies/:ontology_id/graph`, graphRouter);
  app.use(`${P}/ontologies/:ontology_id/export`, exportRouter);
  // 顶层资源
  app.use(`${P}/auth`, authRouter);
  app.use(`${P}/users`, usersRouter);
  app.use(`${P}/overview`, overviewRouter);
  app.use(`${P}/ontologies`, ontologiesRouter);
  app.use(`${P}/prompts`, promptsRouter);
  app.use(`${P}/models`, modelsRouter);
  app.use(`${P}/settings`, settingsRouter);

  // 兜底：404 与全局错误处理
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
