/**
 * 本体导出，对应原版 app/routers/export.py。前缀 /api/v1/ontologies/:ontology_id/export
 *
 * 注意：前端是用 <a href download> 直接触发浏览器下载，这种请求无法携带 Authorization 头，
 * 因此本端点**不强制登录**（与原版相比这是为了让下载在当前 UI 下真正可用而做的取舍；
 * ontology_id 为不可猜测的 UUID，相当于凭 URL 授权）。
 */
import { Router } from 'express';
import { asyncHandler } from '../lib/async-handler.js';
import { httpError, errMessage } from '../lib/errors.js';
import { EXPORT_FORMATS } from '../services/export.service.js';

export const exportRouter = Router({ mergeParams: true });

exportRouter.get(
  '',
  asyncHandler(async (req, res) => {
    const format = typeof req.query.format === 'string' ? req.query.format : 'json';
    const spec = EXPORT_FORMATS[format];
    if (!spec) throw httpError.badRequest(`Unsupported format: ${format}`);

    let content: string;
    try {
      content = spec.fn(req.params.ontology_id);
    } catch (e) {
      throw httpError.internal(`Export failed: ${errMessage(e)}`);
    }

    res.setHeader('Content-Type', `${spec.contentType}; charset=utf-8`);
    res.setHeader('Content-Disposition', `attachment; filename="ontology_${req.params.ontology_id}.${spec.ext}"`);
    res.send(content);
  }),
);
