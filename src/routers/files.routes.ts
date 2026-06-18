/** 文件上传/列表/删除，对应原版 app/routers/files.py。前缀 /api/v1/ontologies/:ontology_id/files */
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { asyncHandler } from '../lib/async-handler.js';
import { ok, created, noContent } from '../lib/respond.js';
import { httpError } from '../lib/errors.js';
import { repos, genId } from '../db/index.js';
import { requireUser } from '../middleware/auth.js';
import { fileOut } from '../projections.js';
import { convertToMarkdown } from '../services/document.service.js';
import { config } from '../config.js';

export const filesRouter = Router({ mergeParams: true });
filesRouter.use(requireUser);

// 内存暂存，随后由我们自行写盘（便于控制保存路径与文件名）
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });

filesRouter.get(
  '',
  asyncHandler(async (req, res) => {
    const files = repos.uploadedFiles.findAll({ ontology_id: req.params.ontology_id });
    ok(res, files.map(fileOut));
  }),
);

filesRouter.post(
  '',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const ontologyId = req.params.ontology_id;
    const project = repos.ontologyProjects.findById(ontologyId);
    if (!project) throw httpError.notFound('Ontology not found');
    if (!req.file) throw httpError.badRequest('未收到文件，请确认以 multipart 表单字段 "file" 上传');

    const uploadDir = path.join(config.uploadsDir, ontologyId);
    fs.mkdirSync(uploadDir, { recursive: true });

    const fileId = genId();
    const ext = path.extname(req.file.originalname);
    const savePath = path.join(uploadDir, `${fileId}${ext}`);
    fs.writeFileSync(savePath, req.file.buffer);

    const mime = req.file.mimetype || 'application/octet-stream';
    const converted = await convertToMarkdown(savePath, mime);

    const dbFile = repos.uploadedFiles.insert({
      id: fileId,
      ontology_id: ontologyId,
      filename: req.file.originalname,
      file_path: savePath,
      file_size: req.file.size,
      mime_type: mime,
      converted_md: converted,
    });
    created(res, fileOut(dbFile));
  }),
);

filesRouter.delete(
  '/:file_id',
  asyncHandler(async (req, res) => {
    const f = repos.uploadedFiles.findOne({ id: req.params.file_id, ontology_id: req.params.ontology_id });
    if (!f) throw httpError.notFound('File not found');
    const filePath = String(f.file_path);
    if (filePath && fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch {
        /* 文件可能已被手动删除，忽略 */
      }
    }
    repos.uploadedFiles.delete(req.params.file_id);
    noContent(res);
  }),
);
