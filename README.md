# CEMS Travel · 欧洲交换旅行

这个仓库收录当前版本的交换地图、结伴日历、行程规划和旅行助手。可以直接在 GitHub 里点开文件，查看任一功能的实现。

| 要找的内容 | 入口 |
| --- | --- |
| 网页和交互 | [Vue 前端](client/src/) |
| 旅行助手、外部 API 和业务逻辑 | [后端](server/src/) · [前后端共用逻辑](server/shared/) |
| 数据库结构与权限 | [SQL 迁移](cloudbase/migrations/) · [云函数](functions/) |
| 地点、天气、路线等网站接口 | [Netlify Functions](client/netlify/functions/) |
| 桌面 AI 连接器 | [MCP 源码与使用说明](integrations/cems-travel-mcp/) |
| 测试、旅行数据处理与演示脚本 | [前端测试](client/tests/) · [后端测试](server/tests/) · [数据工具](tools/) · [演示制作代码](video/) |

## 本地预览

使用 Node.js 22.19 或更高版本。在仓库根目录执行以下命令。启动后打开 [本地交换地图](http://127.0.0.1:5173/#/world-map)。本地预览使用独立数据库，首次启动会创建测试账号，详见[本地登录说明](server/local-preview/README.md)。

```sh
npm ci --prefix server
npm ci --prefix client
cp -n server/.env.example server/.env
cp -n client/.env.example client/.env
npm --prefix server run dev:local
```

## API 和环境变量

浏览源码或启动本地预览无需填写 API 密钥。要启用外部功能，打开对应的示例文件，在自己的配置中取消所需行的注释，并把 `YOUR_...` 换成自己的值。

| 配置位置 | 在哪里填写、用于什么 |
| --- | --- |
| [前端环境变量](client/.env.example) | 在 `client/.env` 填 CloudBase 环境、可发布密钥、浏览器地图密钥和后端地址。带 `VITE_` 的值会随网页分发。 |
| [Google 登录](client/docs/google-login.md) | 在 CloudBase 身份源中填写 Google OAuth 的 Client ID 和 Client Secret，并在 Google 登记自己网站的回调地址。 |
| [服务端环境变量](server/.env.example) | 在 `server/.env` 按功能填写模型、视觉识别、元宝搜索、携程问道、腾讯 ADP、语音识别、地点和图库凭据。 |
| [Netlify Functions](client/netlify/functions/) | 在 Netlify 项目的 Functions 环境中设置 `GOOGLE_MAPS_KEY=YOUR_SERVER_GOOGLE_MAPS_KEY`。通票接口还读取 `CLOUDBASE_ENV_ID=YOUR_CLOUDBASE_ENV_ID` 和 `CEMS_SERVICE_KEY=YOUR_CLOUDBASE_SERVICE_KEY`。 |
| [CloudBase 部署配置](cloudbaserc.json) · [云托管配置](server/cloudbaserc.json) | 部署前将 `your-cloudbase-env-id` 换成自己的环境 ID，并核对区域。空闲匹配云函数从运行环境读取 `TCB_ENV_ID`、`CLOUDBASE_ENV_ID` 或 `SCF_ENV_ID`。 |
| [MCP 连接器](integrations/cems-travel-mcp/) | 本机预览默认连接 `http://127.0.0.1:8788/mcp`。连接自己的部署时设置 `CEMS_MCP_URL=https://YOUR_MCP_HOST/mcp`，按浏览器提示授权。 |

本地地图代理默认指向 8888 端口。使用已部署的地点与路线代理时，在前后端环境文件中填写同一个 `CEMS_MAP_PROXY_ORIGIN`。数据库迁移应按文件名顺序使用。演示视频目录提供制作代码，需自行准备拍摄素材；录屏脚本使用 Playwright。
