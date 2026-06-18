# OntoPrompt 后端 · TypeScript 版

本项目是 [nano-ontoprompt](https://github.com/Carlehyy/nano-ontoprompt) 后端的 **TypeScript 重写版**。
功能与原版 Python(FastAPI) 后端**保持一致**，REST 接口、响应结构、鉴权方式都与原版相同，
因此**原有前端无需改动**（仅需改一行开发代理地址，见下文）。

核心目标：核心语言 TypeScript、结构清晰、开箱即用、**配置集中在一个文件**、
对第三方组件有**降级措施**、出错时给**友好可定位的提示**。

---

## 1. 环境要求

- **Node.js ≥ 22.5**（这是唯一的硬性要求）。
  本项目使用 Node **内置**的 SQLite（`node:sqlite`），因此**不需要**安装数据库、
  不需要 Redis、不需要任何需要本地编译的原生模块，Windows 上同样开箱即用。
- 如果你的 Node 低于 22.5：要么升级 Node（推荐），要么安装备用驱动 `npm install better-sqlite3`
  （程序会自动检测并降级使用，启动时也会给出中文提示）。
- 运行抽取功能时，需要一个**大模型来源**：可以是云端 API（OpenAI / Anthropic / 任意 OpenAI 兼容服务），
  也可以是本地的 OpenAI 兼容服务（如 Ollama、vLLM、LM Studio 等）。其余功能（建模、编辑、导出等）不需要大模型。

---

## 2. 快速开始

### 2.1 启动后端

```bash
cd ontoprompt-ts
npm install        # 安装依赖（无需编译原生模块）
npm start          # 启动后端，默认 http://localhost:8000
```

启动成功后控制台会打印服务地址、健康检查地址和默认管理员账号。
默认管理员：**admin / changeme123**（可在配置中修改）。

> 本项目通过 `tsx` 直接运行 TypeScript，**无需单独的编译步骤**。
> 开发时可用 `npm run dev` 获得文件改动自动重启。

### 2.2 启动前端（沿用原版前端）

原版前端是 Vite + React，无需改动 UI。只需把开发代理指向本地后端：

打开 `frontend/vite.config.ts`，把代理目标从 Docker 服务名改为本机地址：

```ts
server: {
  host: true,
  port: 5173,
  proxy: { '/api': 'http://localhost:8000' }   // 原为 'http://backend:8000'
}
```

然后照常启动前端：

```bash
cd frontend
npm install
npm run dev        # 默认 http://localhost:5173
```

浏览器打开 `http://localhost:5173` 即可使用，登录用上面的默认管理员账号。

---

## 3. 配置（只改一个文件）

所有配置集中在 **`src/config.ts`**，这是**唯一**需要关心的配置入口。
每一项都有合理默认值，可用两种方式修改，二选一即可：

1. **改 `.env` 文件**（推荐）：复制 `.env.example` 为 `.env`，按需填写。
2. **直接改 `src/config.ts` 里的 `DEFAULTS`**。

可配置项一览：

| 配置项 | 环境变量 | 说明 | 默认值 |
| --- | --- | --- | --- |
| 端口 | `PORT` | HTTP 监听端口 | `8000` |
| 数据库文件 | `DATABASE_FILE` | SQLite 文件路径 | `./ontoprompt.db` |
| 上传目录 | `UPLOADS_DIR` | 上传文件存放目录 | `./uploads` |
| 签名密钥 | `SECRET_KEY` | JWT 签名密钥（生产务必修改） | `dev-secret-key-...` |
| 加密密钥 | `ENCRYPTION_KEY` | API Key 加密密钥（空则从签名密钥派生） | 空 |
| 管理员账号 | `FIRST_ADMIN_USER` | 首次启动自动创建 | `admin` |
| 管理员密码 | `FIRST_ADMIN_PASSWORD` | 首次启动自动创建 | `changeme123` |
| 令牌有效期 | `ACCESS_TOKEN_EXPIRE_MINUTES` | 登录令牌有效期（分钟） | `1440` |
| 跨域来源 | `CORS_ORIGINS` | 允许的前端地址，逗号分隔 | `http://localhost:5173,...` |

---

## 4. 目录结构

```
ontoprompt-ts/
├── src/
│   ├── config.ts            ← 唯一配置入口
│   ├── index.ts             程序入口（初始化→种子→启动）
│   ├── app.ts               Express 应用与路由挂载
│   ├── seed.ts              初始化管理员/规则/内置 Prompt
│   ├── builtin.ts           内置 Prompt 加载
│   ├── schemas.ts           入参校验（Zod，对应原版 Pydantic）
│   ├── projections.ts       输出字段裁剪（剔除敏感字段）
│   ├── db/                  数据库层（驱动适配 + 表结构 + 通用仓储）
│   ├── lib/                 基础设施（日志/错误/JWT/加密/密码/响应封装）
│   ├── middleware/          鉴权与全局错误处理
│   ├── services/            业务服务（文档转换/LLM/导出/抽取流水线）
│   ├── engine/              后处理校验器
│   ├── routers/             14 个路由模块（前缀与原版一致）
│   └── data/                内置 Prompt 数据（JSON）
├── tests/run.ts             跨平台端到端自测（npm test）
├── .env.example
└── package.json
```

---

## 5. 第三方组件与降级措施

容错是本项目的重点。所有"可选/外部"能力都有降级路径，缺失或出错时**不影响整体运行**：

- **数据库驱动**：优先用 Node 内置 `node:sqlite`；若不可用则自动尝试 `better-sqlite3`；
  都不可用时给出升级 Node 或安装备用驱动的中文提示。
- **文档解析**：txt/md/csv 直接读取（零依赖）；docx 用 `mammoth`、pdf 用 `pdf-parse`、
  xlsx 用 `xlsx`，且**各自按需加载并独立容错**——某种格式解析失败只会让该文件返回一段占位说明，
  其余文件照常参与抽取，上传不会失败。
- **异步任务**：原版用 Celery + Redis，本项目改为**进程内后台执行**（即原版在连不上 Redis 时的回退路径），
  因此**无需 Redis、无需独立 worker**，提交后立即返回任务 ID，前端轮询进度，体验一致。
- **LLM 响应解析**：JSON 解析失败时依次尝试 `jsonrepair` 修复、截取首尾大括号，最大化兼容不规范输出。
- **API Key 加密**：用 Node 内置加密；密钥变更导致旧值无法解开时，按"未配置 Key"处理并告警，不会使服务崩溃。

---

## 6. 测试

```bash
npm test       # 跨平台端到端自测（含 mock 大模型的抽取全流程），无需 curl/bash/真实大模型
npm run typecheck   # TypeScript 类型检查
```

`npm test` 会用一个临时数据库与本地 mock 大模型，真实地把登录、增删改查、图谱、导出、
Prompt、设置、以及**抽取流水线 happy path**（实体/关系/逻辑/动作生成、二次去重）跑一遍。

---

## 7. 与原版的有意差异（功能等价，实现更稳）

| 方面 | 原版 | 本项目 | 影响 |
| --- | --- | --- | --- |
| 异步任务 | Celery + Redis | 进程内后台执行 | 无需 Redis；用户体验一致 |
| 数据库 | SQLAlchemy + SQLite | `node:sqlite` 内置驱动 | 零安装零编译；接口行为一致 |
| API Key 加密 | Python Fernet | Node AES-256-GCM | 全新数据库无影响（仅加解密自洽即可） |
| function_code 语法检查 | Python `ast.parse` | 括号配平启发式 | Node 端无法解析 Python；仅影响该项的置信度微调与一条校验提示 |
| 导出接口鉴权 | 需登录 | 不需登录 | 为支持前端 `<a download>` 直接下载（ID 为不可猜测 UUID） |

---

## 8. 常见问题

- **启动报"端口已被占用"**：改 `.env` 里的 `PORT`，或关闭占用 8000 端口的程序。
- **启动报数据库驱动不可用**：升级 Node 到 ≥ 22.5，或 `npm install better-sqlite3`。
- **前端能打开但接口 401/403**：确认已登录、令牌未过期；确认 `vite.config.ts` 代理已指向 `http://localhost:8000`。
- **抽取一直失败**：检查"模型配置"里的 API Key / Base URL 是否正确，可用模型管理里的"测试连接"排查；
  若用本地服务，确认地址形如 `http://localhost:11434/v1`（OpenAI 兼容路径）。
- **上传的 PDF/Word 没提取到文本**：确认相关解析库已随 `npm install` 安装；扫描版 PDF 可能无文本层。
