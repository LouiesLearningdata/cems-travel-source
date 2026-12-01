# WonderTravel Agent Server

2026-10-28：已在本地接入腾讯云元宝搜索 `SearchPro`，供全局助手和新版随行助手研究公开交通/旅行资料。响应必须为 `standard`；使用独立的 `YUANBAO_SEARCH_SECRET_ID`、`YUANBAO_SEARCH_SECRET_KEY`（STS 时另加 TOKEN）。航班、酒店研究同时调用既有携程问道（`WENDAO_API_KEY`），以问道回答为最高优先级，元宝补充候选；空候选仍可查问道。新增 `POST /api/travel/search`，仅本人有效会话可用。复测：`npm run smoke:yuanbao`、`npm run smoke:travel-research`。详见[接入说明](../specs/website-v2/yuanbao-search.md)和[对照测试](../outputs/yuanbao-search/crosscheck/对照测试结论.md)。本次尚未发布生产。

AI Agent 服务（pi-mono + 腾讯 LKEAP）：攻略解析 / 行程大纲生成 / 对话微调 / 全局智能助手 / 天气（Open-Meteo）/ 图片（Wikimedia Commons）/ 日历订阅链接抓取。

> 全局 PI 助手只做推理，受控工具由前端经本人 CloudBase SDK 会话 + RLS 执行。独立的 `/api/travel` 模块通过用户令牌访问 PG，天气后台任务另用服务端工作密钥；这些凭据不进入模型上下文。
> 日历订阅和旧大纲任务另有容器本地文件存储，见下方的已知限制。

## 本地开发

服务端要求 Node.js ≥22.19（`server/.nvmrc` 为 22；容器使用 Node 22），与已安装 Pi 0.85.1 的运行要求一致。

```bash
cd server
cp .env.example .env        # 填入 LKEAP_API_KEY（密钥仅存本地 .env，已 gitignore）
npm install
npm run dev                 # 默认 :8787
npm run smoke               # LKEAP 连通性冒烟（文本 + 多模态）
```

前端（client/.env）需要 `VITE_API_URL=http://localhost:8787`。

### 本机测试账号

已为本机创建独立的 CloudBase 用户名密码账号，凭据保存在受忽略、权限为 `0600` 的 `server/data/local-test-account.json`。首次在本地登录页输入该密码；之后由官方 SDK 保留登录会话，无需 Google 授权。

在 `server` 目录执行 `npm run dev:test`，同时启动 `http://localhost:5173` 的前端和仅监听回环地址的后端，并开放该账号 8 小时。结束时按 Ctrl+C，或执行 `npm run dev:test:stop` 收回云端测试权限。进程异常退出时，窗口也会在到期后自动失效；重新启动可开启下一次测试。

测试入口要求开发构建、本地域名和启动器注入的开关。前后端同时校验指定 UID、窗口有效期；正式构建不开放测试入口，正常后端拒绝测试身份。数据库按版本迁移增加短期准入，保留旅行归属、成员、版本和存储路径权限，测试账号没有审核员权限。云端短期窗口生效期间，该账号的真实用户令牌可按原 RLS 访问自己的数据和已公开内容，因此密码仍须保留在本机。不要把 `server/data` 或测试环境变量部署到正式环境。

所有 Agent 对话和行程调整输入框都支持点击麦克风输入。识别文字保留为草稿，需核对后主动发送；连接、录音和收尾期间暂停发送。关闭面板、切换页面或账号会取消采音，失败后仍可编辑文字。2026-10-21 09:59 UTC，腾讯 `16k_zh_en_2.0` 已成功转写 2.8 秒合成语音“请帮我规划去苏黎世的路线。”，返回 `code=0` 与会话结束响应。后续对照实验仍发现不同接入路径的额度结果不一致，因此不宣称 4004 永久解决；详见 [ASR 诊断记录](../specs/website-v2/asr-4004-diagnosis.md)。

2026-10-21 已将 `traveltime-api-013` 与 ASR 配置发布到现有 CloudBase 服务。15:18:03 UTC，正式 Netlify 网页的“我的 → 语音输入检测”通过当前 Google 登录会话完成真实签名与腾讯握手，返回 `code=0`、引擎 `16k_zh_en_2.0`。该检测不录音；真人麦克风转写、持续可用性和资源包实际抵扣仍需另行核验。

## 部署（CloudRun，须经用户确认后执行）

1. **镜像**：根目录构建并推送
   ```bash
   docker build -t wondertravel-agent-server ./server
   ```
   或使用 CloudBase 云托管「本地代码部署」（自动构建 Dockerfile）。

2. **环境变量**（CloudRun 服务配置，密钥不得进入代码库）：
   | 变量 | 值 |
   |---|---|
   | `LKEAP_API_KEY` | LKEAP 密钥（sk-tp-…） |
   | `LKEAP_BASE_URL` | https://api.lkeap.cloud.tencent.com/plan/v3 |
   | `LKEAP_MODEL` | hy4-preview |
   | `ALLOWED_ORIGINS` | https://cems-travel.netlify.app（+本地开发地址；前端改名时需同步此项） |

3. **前端**：Netlify 环境变量新增 `VITE_API_URL=<CloudRun 服务域名>`，与后端**同时部署**。

4. **回滚**：CloudRun 控制台回退上一版本镜像即可（服务无状态，无数据迁移风险）。

## API

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | /health | 健康检查 |
| GET | /api/weather?place=&start=&end= | 天气（≤16 天预报 / 超期气候参考 / 不可用降级） |
| POST | /api/guide/parse | 攻略解析（link/screenshot/text 三通道，失败返回 fallback_hint；截图走视觉桥接） |
| POST | /api/itinerary/generate | 生成行程大纲（天气+攻略+成员汇合信息 → 结构化 JSON + 真实图片） |
| POST | /api/itinerary/chat | 大纲对话微调（返回修订版完整大纲） |
| POST | /api/assistant/chat | 项目内 PI 旅行访谈，仅返回对话；已有介绍页访谈不访问账号工具 |
| POST | /api/travel/speech/session | Google 登录后获取腾讯 ASR 短时签名；密钥仅服务端 |
| POST | /api/travel/trips/:id/companion | 当前旅行随行对话、地点/天气工具与调整预览；不写数据库 |
| POST | /api/assistant/chat-stream | 需 Google 会话的 PI 助手，SSE 事件 done / error；浏览器执行受控工具循环 |
| POST | /api/calendar/fetch-url | 抓取日历订阅链接（.ics）并登记订阅：`{url, uid?}` → `{url, calendarName, eventCount, ics, subscription}` |
| GET | /api/calendar/subscriptions?uid= | 某用户已登记的订阅链接列表 |
| DELETE | /api/calendar/subscriptions/:id?uid= | 移除一条订阅登记 |

### 日历订阅链接导入

前端日程页「链接导入」用：用户粘贴第三方日历的**订阅/导出地址**（如高校课表 `HSGCalendar.ics`、Google 日历「秘密地址」），由本服务代理抓取。

- 为什么必须走服务端：第三方 .ics 普遍不带 CORS 头，浏览器直连必然失败；抓取还统一了 SSRF 防护（`utils/fetchSafe.ts`）、超时与体积上限。
- 抓到的**原文**回传前端，由 `client/src/utils/parseIcs.ts` 解析（与本地文件导入共用同一解析器），因此前端可先预览再确认写入 `user_schedule`。
- 服务端不做 ICS 解析，只做「抓取 + 合法性校验 + 订阅登记」。
- 校验失败的错误码：`not_calendar`（不含 `BEGIN:VCALENDAR`）、`empty_calendar`(0 个 VEVENT)、`upstream_error`（HTTP 非 2xx）、`unsafe_url`（内网地址）、`fetch_failed`（网络/超时）。
- **订阅登记表**：链接按 `uid + url` 唯一登记到 `data/calendar-subscriptions.json`，记录日历名、首次/最近抓取时间、抓取次数、事件数，前端可一键重新同步。写失败只记日志，不影响导入。
  - ⚠️ CloudRun 容器文件系统是临时的，实例重建后登记表会丢（不影响已导入的日程）；如需长期保留应改存数据库。
- 相关环境变量：`CALENDAR_FETCH_TIMEOUT_MS`（默认 15000）、`CALENDAR_MAX_BYTES`（默认 2097152）、`CALENDAR_STORE_FILE`（默认 `data/calendar-subscriptions.json`）。

### 项目内 PI 旅行助手

- ADP 不再参与助手请求；沿用项目 `completeFast` 的 PI / 腾讯 LKEAP 模型配置。
- `/chat-stream` 校验真实用户会话；普通环境要求 Google 身份，本地测试窗口支持已登记的独立测试账号。令牌仅用于身份验证，不放进模型上下文。
- 模型提出白名单工具，由浏览器以本人 CloudBase 会话读取数据；结果回传模型继续回答，最多 5 轮。
- 修改先展示前后差异，用户应用后由浏览器保存。限定当前旅行的规划偏好、本人汇合信息、已有正式行程，不使用服务端管理密钥代写。
- 支持取消后续操作；已发送的数据库保存不可承诺撤回。彩虹边缘只在页面工具执行时显示。
- 新版对话规划支持在目的地页收集日期、人数和偏好，直接创建真实旅行并连续进入 `/travel/:id`。工作区支持继续通过对话设计、调整每天的地点与时间；候选在聊天中预览，确认后保存为正式行程。创建、条件、候选和正式行程使用本人会话及版本化 RPC；不会覆盖未保存编辑，不复用旧提案写动作。
- `get_planning_options` 提供真实地点与来源；模型只选择地点 ID、日期和可选开始时间。`POST /api/travel/trips/:id/plan` 支持可选 `schedule`，程序补全资料库坐标、用时与来源，并校验日期、季节、重叠、锁定项目与已订住宿距离。
- 旧版 `/trip/:proposalId` 的修改建议继续使用数字编号和变更确认；聊天记录按账号及旅行隔离，切换旅行会停止后续工具操作。
- 设计、权限与验收约定见 `../specs/website-v2/assistant-agent.md`。
- 对话创建与每日设计的执行和验收见 `../specs/website-v2/assistant-conversation-planning.md`。

## 正式助手模型分工（2026-11-11）

主助手、正式工作区随行助手及旧途中助手通过 Pi 调用 `hy4`，负责用户交互、工具选择、派单和最终审核。主模型可派发一个 `research` 或 `decision` 子任务，子 Agent 使用 `deepseek-v4.1-flash-1017`，结果回到主模型审核后再使用既有前端协议继续。

主模型、子 Agent 和快模型共用 `LKEAP_BASE_URL`、`LKEAP_API_KEY`，没有独立子 Agent 凭证。配置如下：

```env
LKEAP_MODEL=hy4
LKEAP_SUBAGENT_MODEL=deepseek-v4.1-flash-1017
LKEAP_FAST_MODEL=deepseek-v4.1-flash-1017
```

子 Agent 只分析本轮已有上下文和工具证据，返回分析状态、替代方案、个人影响、来源及待核验项。需要新资料时，由主模型请求原有白名单工具。子 Agent 没有数据库、工具执行或保存权限，不能递归派单，不能同时返回写入动作。每次正式助手请求最多一个子任务，格式修复不重置额度，主子调用共享请求截止时间和取消信号。子任务失败不伪装成成功；正式计划仍需用户确认并通过原有权限、版本和确定性校验。

团队报告是固定的只读专业流程，使用子模型；既有攻略解析、风格抽取等继续使用快模型。该分工通过现有正式服务执行，不创建演示账号，也不读取浏览器演示档案。这是项目内部的 DeepSeek 子 Agent 实现，没有引入 Deep Agents、LangGraph 或 DeepSeek Harness 框架。

`/health` 的 `assistant.models` 返回实际加载的模型 ID，代表配置诊断，不代表已经通过供应商连通测试。`npm run smoke:agent-models` 对主、子模型各发起一次无私人数据的只读调用；仅在配置可用于应用服务的接口授权后执行。真实联调不会创建账号或修改业务数据。

正式发布的接口前提：当前本地配置仍是 `/plan/v3` 的个人 Token Plan 地址。腾讯云[个人套餐说明](https://cloud.tencent.com/document/product/1823/130060/)限制其用于自定义应用后端。应由项目方配置具有应用服务权限、同时开放两个模型的接口和密钥；不得把仅更换模型 ID 当作获得正式服务权限。可参考[TokenHub API 使用说明](https://cloud.tencent.com/document/product/1823/130078)。本轮修改源码和本地模型配置不等于线上部署或账号授权已完成。

## PI 架构审查（2026-10-20 历史记录）

项目安装的是 `@earendil-works/pi-ai@0.85.1`。它提供统一模型调用；项目自行实现 JSON 工具协议、浏览器执行循环、取消和人工确认，尚未接入 `pi-agent-core` 的统一 Agent 运行时。可保留现有 Pi 适配层，先统一项目自己的执行规则。官方职责说明见 [pi-ai](https://github.com/earendil-works/pi/blob/main/packages/ai/README.md) 和 [pi-agent-core](https://github.com/earendil-works/pi/blob/main/packages/agent/README.md)。

当前链路：用户问题 → 服务端验证与 PI 推理 → 共享协议校验 → 浏览器执行白名单工具 → 带参数回传观察 → 最终回答或用户确认修改。

```mermaid
flowchart LR
  A[用户问题] --> B[身份与请求校验]
  B --> C[Pi 模型调用]
  C --> D[共享协议校验]
  D --> E[浏览器执行白名单工具]
  E -->|工具名、参数与真实结果| C
  D --> F[回答或页面引导]
  D -->|旧工作台修改建议| G[用户查看差异并确认]
  G --> H[本人会话与数据库权限校验]
```

| 问题 | 影响与本轮处理 |
|---|---|
| Pi 的流式错误终态被忽略 | 已修复：错误、取消、缺少正常终态、输出截断均不能产生成功 `done`。 |
| 输出 token 额度只写在模型元信息 | 已修复：实际请求传 `max_tokens`，取消与超时分别分类，单次调用的预算覆盖内部重试。 |
| 主工作区 UUID 与助手旧编号脱节 | 已修复当前旅行读取、正式行程读取、页面引导、未保存值区分，以及账号/旅行隔离。新工作区随行助手提供独立调整预览，确认后由本人会话及版本化 RPC 保存。 |
| 同一工具不同查询覆盖彼此，随行助手丢跨轮观察 | 已修复：按工具和参数保留观察；随行助手轮次耗尽时明确失败，不返回中间动作。 |
| 旧行程更名的详情并发覆盖 | 已修复：清理旧地点详情时，条件更新同时比较详情快照，防止覆盖其他编辑者的新进度。 |
| 外部 Agent 的只读令牌可调用写 RPC | 已新增 `../cloudbase/migrations/20261020192554_enforce_agent_grant_scope.sql`：六个写 RPC 统一要求 `read_write`。仅完成本地源级检查，尚未执行迁移或验证真实数据库角色。 |
| 后台大纲任务缺少身份与归属检查 | 已修复四个任务入口：要求 Google 会话、绑定可信账号、查询和取消只限创建者，并重新检查关联旅行的 RLS 访问权。前端同步携带本人会话；任务响应不暴露内部账号字段且禁止缓存。 |
| 旧正式行程替换先删后插 | 已改为单次事务 RPC，保留手动条目；新增 `../cloudbase/migrations/20261020193156_atomic_outline_itinerary.sql`。必须先应用迁移，再部署调用该 RPC 的客户端。 |
| 切换旅行后旧请求覆盖新页面 | 已修复读取和保存结果的账号、旅行匹配检查，并用真实 Vue 组件测试验证晚返回请求不会替换当前工作区。 |

数据库修复目前仅存在本地迁移，尚未在真实 PG 中执行。发布前应先应用两份迁移，验证只读令牌无法写入，以及事务插入失败会保留旧行程，再同步部署前后端。没有可信账号归属的旧文件任务将不可查询或取消，需要重新生成；升级不迁移或删除已保存的业务行程。

后续架构工作：

- **P2，执行循环与总预算分散**：全局助手、随行助手及大纲生成分别管理循环和解析重试；应统一每次用户操作的总时限、工具预算、观察标识及错误协议，避免嵌套重试放大时延。
- **P2，本地任务存储无法支持多实例恢复**：JSON 文件与运行中控制器只属于当前容器，实例重建或多副本路由时无法可靠找回或取消任务，应迁移到共享持久化任务存储。

验证范围：真实 Pi SDK + 模拟网络的离线回归、前后端类型检查、前端构建、客户端测试和本地 HTTP 认证测试。未调用真实模型，未用 Google 账号完成云端写入验收，未部署前后端或应用数据库迁移。

可从项目根目录运行针对性回归：

```bash
node --import ./server/node_modules/tsx/dist/loader.mjs --test client/tests/assistant-agent.test.mjs client/tests/assistant-persistence.test.mjs client/tests/assistant-workspace-view.test.mjs client/tests/intrip-agent.test.mjs client/tests/outline-application.test.mjs server/tests/llm.test.ts server/tests/http-error.test.ts server/tests/outline-jobs-auth.test.ts cloudbase/tests/agent-scope-migration.test.mjs
```

## 视觉桥接（pi-vision-bridge 架构）

`hy4-preview` 为纯文本模型；截图识别由独立视觉模型 **GLM-4V-Flash**（OpenAI 兼容，llmapi.paratera.com）承接（参考 bestxiangest/pi-vision-bridge）：

```
截图(base64) → GLM-4V-Flash 按 objective 转写攻略内容 → hy4-preview 解析为结构化攻略 JSON
```

- objective 驱动（转写而非通用描述）、temperature 0.1、单轮独立请求、内容寻址缓存（SHA-256）
- 环境变量：`VISION_BASE_URL` / `VISION_API_KEY` / `VISION_MODEL`（key 仅存服务端 .env）
- 该端点 `max_tokens` 上限 1024；视觉模型不可用时自动降级为"请粘贴文字"引导

## 已知限制

- 大纲生成耗时约 1-4 分钟（推理模型 + 图片逐地点检索），前端已做进度提示与 300s 超时。

## 旅行中随行助手

实现、配置和验收记录见 [旅行中助手](../specs/website-v2/in-trip-companion.md)。新版工作区右下角提供语音草稿、地点确认、Google 路线入口、指定日期天气及行程调整预览。语音需补齐 `TENCENT_ASR_APP_ID`、`TENCENT_ASR_SECRET_ID`、`TENCENT_ASR_SECRET_KEY`；精确定位不发送给通用模型，不持久化。

中英文语音引擎均默认 `16k_zh_en_2.0`，可通过 `TENCENT_ASR_ENGINE_ZH` / `TENCENT_ASR_ENGINE_EN` 覆盖。前端已适配大模型 2.0 的句子列表、临时/确定状态及完整文本快照，保留旧实时接口结果格式的兼容。服务不会在额度错误时自动切换到其他计费引擎。

资源包需与调用账号、实时识别大模型 2.0 类型及普通版/跨境版相符，且已生效、未过期、有余量。`4004` 表示当前调用未取得可用额度；应先核对资源包明细，不以开启后付费替代排查。2026-10-21 09:59 UTC，本地 `16k_zh_en_2.0` 已成功转写合成中文短句并正常结束会话（详见上方测试账号记录）；资源包实际抵扣和真人麦克风流程仍待核验。
