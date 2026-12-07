# CEMS Travel（漫途 WonderTravel）

面向 CEMS 交换生的欧洲旅行网页：交换地图、AI 创建旅行、行程工作台、随行模式、同城同学「一起有空」、学期规划与路线分享。

开发者必读：

- [AGENTS.md](AGENTS.md)：给 AI 与开发者的开发规则（样式、复用、fallback、文档）
- [docs/STYLE.md](docs/STYLE.md)：样式规范与 design token 清单
- [MCP.md](MCP.md)：MCP 接入能力、实测结果与本机复测方法

> **2026-12-05 · 首次使用流程与 Agent 共用资料上线**：英文界面景点名、建旅行对话不再重复询问已知偏好，各 Agent 可共用引导资料（后端 `traveltime-api-028`，数据库迁移 `20261127173000`，前端 Netlify）。上线记录见 [specs/release-2026-12-05.md](specs/release-2026-12-05.md)。

> **2026-11-23 · 交换地图与新手引导上线**：新版交换地图、新手任务清单与页面提示、同城同学「一起有空」、欢迎页素材更新已上线（仅前端 Netlify，后端仍为 `traveltime-api-025`）。上线记录见 [specs/release-2026-11-23.md](specs/release-2026-11-23.md)。

> **2026-11-22 · AI 创建旅行上线**：「计划一次旅行」改为 AI 对话引导填写，「我的旅行」页重新整理，创建者可永久删除旅行；随行模式、交换灵感与欢迎页更新一并上线（后端 `traveltime-api-025`，数据库迁移 `20261122120000`，前端 Netlify）。上线记录见 [specs/release-2026-11-22.md](specs/release-2026-11-22.md)。

> **2026-11-21 · 知识库上线**：交通、旅行（地区 × 季节）、应急、交换院校四个知识库，以及 Agent 查询工具 `query_knowledge`，已上线（后端 `traveltime-api-023`，前端 Netlify）。设计见 [specs/knowledge-bases/README.md](specs/knowledge-bases/README.md)，上线记录见 [release-2026-11-21.md](specs/knowledge-bases/release-2026-11-21.md)。

> **2026-10-15 · CEMS Travel UI**：用户已批准 B「旅行杂志 / Dispatch」视觉方案。产品定位见 [PRODUCT.md](PRODUCT.md)，样式规范见 [docs/STYLE.md](docs/STYLE.md)，token 唯一来源为 `client/src/styles/main.css`。历史原型保留在 `client/prototypes/cems-ui`，仅供参考。

## 技术栈

- **前端**：Vue 3 + Vite + TypeScript + Pinia + Vue Router + Element Plus，地图用 Leaflet（Google Map Tiles）
- **后端**：Express + TypeScript（`server/`），AI 能力走腾讯 LKEAP，部署在 CloudBase 云托管
- **数据**：CloudBase PostgreSQL（RLS），前端通过 CloudBase Web SDK 直连；迁移在 `cloudbase/migrations/`
- **认证**：CloudBase 身份认证（Google 登录、邮箱验证码）
- **边缘函数**：Netlify Functions（`client/netlify/functions/`），代理境外服务（Google Places、路线、天气等）

## 项目结构

```
├── client/                 # 前端
│   ├── src/
│   │   ├── views/          # 路由页面（路由表见 router/index.ts）
│   │   ├── components/     # 通用与业务组件
│   │   ├── travel/ team/ semester/ onboarding/ stories/ exchange/ profile/  # 各功能域
│   │   ├── stores/         # Pinia 状态
│   │   ├── utils/          # 工具函数（新增前先搜这里，避免重复实现）
│   │   ├── constants.ts    # 常量与跨组件共用的小函数
│   │   ├── i18n/           # 中英文案（英文界面为验收基准）
│   │   └── styles/main.css # design token 唯一来源
│   ├── netlify/functions/  # Netlify Functions
│   └── tests/              # 前端测试（node:test）
├── server/                 # Agent 服务（Express）
│   ├── src/                # 路由、Agent、工具
│   ├── shared/             # 前后端共用的类型与纯函数
│   └── tests/
├── cloudbase/migrations/   # 数据库迁移（表结构的权威来源）
├── specs/                  # 各功能的需求、设计、验收与上线记录
└── docs/
    ├── STYLE.md            # 样式规范
    └── archive/            # 已过期的早期规格，仅作历史参考
```

## 快速开始

```bash
cd server && npm install
cd ../client && npm install
```

环境变量参考 `server/.env.example` 与 `client/.env.example`（不要提交真实的 `.env`）。

```bash
# 后端（默认端口 8787）
cd server && npm run dev

# 前端（Vite，默认 http://localhost:5173）
cd client && npm run dev
```

不连接云端账号的本地密码预览：在 `server` 目录执行 `npm run dev:local`，说明见 [server/local-preview/README.md](server/local-preview/README.md)。

## 线上环境（已部署）

| 端 | 平台 | 地址 |
|---|---|---|
| 前端 | Netlify（cems-travel） | https://cems-travel.netlify.app |
| 后端 | CloudBase 云托管（traveltime-api） | https://traveltime-api-301139-11-1380572506.sh.run.tcloudbase.com |

- 前端环境变量 `VITE_API_URL` 指向后端云托管域名，已在 Netlify 站点变量与 `client/.env` 同步
- 后端环境变量 `ALLOWED_ORIGINS` 必须包含 `https://cems-travel.netlify.app`。更换前端域名时，除 Google OAuth 回调和 CloudBase WEB 安全域名外，还必须同步云托管服务的这项配置；否则 AI 推荐等接口会在跨域预检时被拒绝。
- 后端监听端口 8787，镜像由 `server/Dockerfile` 在云端构建

地区推荐在基本信息与旅行风格加载完成、进入第三步后自动生成。输入相同则复用已保存的推荐，修改目的地、日期、人数或风格后重新生成；失败提示保留在页面中，可手动重试。

地区推荐照片使用 Google Places 按地点名称、旅行目的地和坐标匹配，通过同源 `/api/places` 代理取图，并展示 Google Maps 来源及作者。照片引用不落库；无可靠匹配、无照片，或美食尚未对应具体餐厅时保留占位图，不以维基百科同名图片替代。

### 重新部署

```bash
# 后端（CloudBase 云托管，源码构建）
# 在 CodeBuddy 中执行：manageCloudRun action=deploy serverName=traveltime-api targetPath=<abs>/server

# 前端
cd client && npm run build && npx netlify deploy --prod --dir=dist
```

## 运行测试

```bash
cd server && npm test
```

服务端测试默认使用 `server/node_modules` 里的 PGlite 跑 SQL 测试，可用 `CEMS_PGLITE_PATH` 改路径。

```bash
cd client && npm test
```

前端的 `*-browser.test.mjs` 需要 Playwright 和 Chromium。没有全局安装 `playwright` 时，用两个环境变量指向本机已有的版本：`CEMS_PLAYWRIGHT_PATH`（Playwright 的 `index.mjs`）和 `CEMS_CHROMIUM_PATH`（Chromium headless shell 的可执行文件）。浏览器启动失败时测试会直接报错，不会卡住。

## 后端接口

所有路由在 `server/src/index.ts` 挂载，以代码为准：`/api/weather`、`/api/guide`、`/api/itinerary`、`/api/assistant`、`/api/booking`、`/api/geo`、`/api/places`、`/api/intrip`、`/api/calendar`、`/api/travel`、`/api/onboarding`、`/api/dida`。业务数据（日程、群组、旅行等）由前端经 CloudBase SDK 直接读写 PostgreSQL，不经过这些接口。

## CloudBase 连接信息

| 项目 | 值 |
|------|-----|
| **环境 ID (EnvId)** | `testing-traveling-d0d6rjcec95778` |
| **环境别名** | testing-traveling |
| **地域** | ap-shanghai |
| **套餐** | 个人版 (baas_personal) |
| **后端模式** | PostgreSQL (CloudBase PG) |
| **PG 实例** | `pgdb-oxw9xbwf` |
| **静态托管域名** | `testing-traveling-d0d6rjcec95778-1380572506.tcloudbaseapp.com` |
| **云函数命名空间** | `testing-traveling-d0d6rjcec95778` |

表结构以 `cloudbase/migrations/*.sql` 为准，不在本文维护表清单。

### 配置文件

- `cloudbaserc.json` - CloudBase CLI 项目配置（环境绑定、函数定义、迁移目录）
- `config/mcporter.json` - MCP 服务器配置
- `client/.env` - 前端 SDK 配置（EnvId、Region、AccessKey）

### CloudBase 控制台

- [环境概览](https://tcb.cloud.tencent.com/dev?envId=testing-traveling-d0d6rjcec95778#/overview)
- [PostgreSQL 数据库](https://tcb.cloud.tencent.com/dev?envId=testing-traveling-d0d6rjcec95778#/db/pg)
- [云函数](https://tcb.cloud.tencent.com/dev?envId=testing-traveling-d0d6rjcec95778#/scf)
- [静态托管](https://tcb.cloud.tencent.com/dev?envId=testing-traveling-d0d6rjcec95778#/static-hosting)

## License

MIT
