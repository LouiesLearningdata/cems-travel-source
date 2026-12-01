# Google 登录

前端通过 CloudBase SDK 发起 OAuth 登录。要在自己的环境启用此功能，在 Google Cloud 创建 Web 应用客户端，再在 CloudBase 的 Google 身份源填写以下两项。

| 控制台字段 | 占位符 |
| --- | --- |
| Google Client ID | `YOUR_GOOGLE_OAUTH_CLIENT_ID` |
| Google Client Secret | `YOUR_GOOGLE_OAUTH_CLIENT_SECRET` |

将网站域名加入 CloudBase 的 Web 安全域名列表。将实际请求中的完整回调地址加入 Google 的已授权重定向 URI，其路径及末尾斜杠须一致。项目在本地使用 `http://localhost:5173/`，独立部署的地址示例为 `https://YOUR_FRONTEND_HOST/`。应用部署在子路径时也要包含该路径。请求的权限为 `openid profile email`。

网页使用[前端配置模板](../.env.example)连接自己的 CloudBase 环境。Google Client Secret 保存在 CloudBase 身份源配置中。登录开始时保存一次性 state，回调由[登录处理逻辑](../src/utils/googleOAuth.ts)校验。
