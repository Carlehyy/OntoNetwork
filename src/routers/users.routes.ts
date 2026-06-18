/** 用户管理路由（仅管理员），对应原版 app/routers/users.py。前缀 /api/v1/users */
import { Router } from 'express';
import { asyncHandler } from '../lib/async-handler.js';
import { ok, created, noContent } from '../lib/respond.js';
import { httpError } from '../lib/errors.js';
import { repos, genId } from '../db/index.js';
import { hashPassword } from '../lib/password.js';
import { requireUser, requireAdmin } from '../middleware/auth.js';
import { userOut } from '../projections.js';
import { UserCreate, UserUpdate, clean } from '../schemas.js';

export const usersRouter = Router();

// 所有用户管理接口都要求管理员
usersRouter.use(requireUser, requireAdmin);

usersRouter.get(
  '',
  asyncHandler(async (_req, res) => {
    const users = repos.users.findAll();
    ok(res, users.map(userOut), 'ok');
  }),
);

usersRouter.post(
  '',
  asyncHandler(async (req, res) => {
    const body = UserCreate.parse(req.body);
    const dupe =
      repos.users.findOne({ username: body.username }) || repos.users.findOne({ email: body.email });
    if (dupe) throw httpError.conflict('Username or email already exists');
    const user = repos.users.insert({
      id: genId(),
      username: body.username,
      email: body.email,
      password_hash: hashPassword(body.password),
      role: body.role,
    });
    created(res, userOut(user));
  }),
);

usersRouter.get(
  '/:user_id',
  asyncHandler(async (req, res) => {
    const user = repos.users.findById(req.params.user_id);
    if (!user) throw httpError.notFound('User not found');
    ok(res, userOut(user), 'ok');
  }),
);

usersRouter.put(
  '/:user_id',
  asyncHandler(async (req, res) => {
    const user = repos.users.findById(req.params.user_id);
    if (!user) throw httpError.notFound('User not found');
    const body = UserUpdate.parse(req.body);
    const updated = repos.users.update(req.params.user_id, clean(body));
    ok(res, userOut(updated!), 'ok');
  }),
);

usersRouter.delete(
  '/:user_id',
  asyncHandler(async (req, res) => {
    if (req.params.user_id === String(req.user!.id)) {
      throw httpError.badRequest('Cannot delete yourself');
    }
    const user = repos.users.findById(req.params.user_id);
    if (!user) throw httpError.notFound('User not found');
    repos.users.delete(req.params.user_id);
    noContent(res);
  }),
);
