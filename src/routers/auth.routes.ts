/** 认证相关路由，对应原版 app/routers/auth.py。前缀 /api/v1/auth */
import { Router } from 'express';
import { asyncHandler } from '../lib/async-handler.js';
import { ok, created, message } from '../lib/respond.js';
import { httpError } from '../lib/errors.js';
import { repos, genId } from '../db/index.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { createAccessToken } from '../lib/jwt.js';
import { requireUser } from '../middleware/auth.js';
import { userOut } from '../projections.js';
import { LoginRequest, RegisterRequest, PasswordChangeRequest } from '../schemas.js';

export const authRouter = Router();

authRouter.post(
  '/login',
  asyncHandler(async (req, res) => {
    const body = LoginRequest.parse(req.body);
    const user = repos.users.findOne({ username: body.username, is_active: 1 });
    if (!user || !verifyPassword(body.password, String(user.password_hash))) {
      throw httpError.unauthorized('Invalid username or password');
    }
    const token = createAccessToken({ sub: String(user.id), role: String(user.role) });
    ok(res, { access_token: token, token_type: 'bearer' }, 'ok');
  }),
);

authRouter.post(
  '/register',
  asyncHandler(async (req, res) => {
    const body = RegisterRequest.parse(req.body);
    const dupe =
      repos.users.findOne({ username: body.username }) || repos.users.findOne({ email: body.email });
    if (dupe) throw httpError.conflict('Username or email already exists');
    const user = repos.users.insert({
      id: genId(),
      username: body.username,
      email: body.email,
      password_hash: hashPassword(body.password),
      role: 'viewer',
    });
    created(res, userOut(user));
  }),
);

authRouter.get(
  '/profile',
  requireUser,
  asyncHandler(async (req, res) => {
    ok(res, userOut(req.user!), 'ok');
  }),
);

authRouter.put(
  '/password',
  requireUser,
  asyncHandler(async (req, res) => {
    const body = PasswordChangeRequest.parse(req.body);
    const user = req.user!;
    if (!verifyPassword(body.current_password, String(user.password_hash))) {
      throw httpError.badRequest('Current password incorrect');
    }
    repos.users.update(String(user.id), { password_hash: hashPassword(body.new_password) });
    message(res, 'Password updated');
  }),
);
