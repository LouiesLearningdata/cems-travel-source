# Google 登录接入

## 当前状态（2026-09-22）

- CloudBase 环境：`testing-traveling-d0d6rjcec95778`。
- Google 身份源已启用，已有 Client ID / Client Secret；Scope 已补为 `openid profile email`。
- 登录页与注册页已增加 Google 入口，使用 CloudBase SDK，同窗口跳转。
- 浏览器保存一次性 state、原页面和时间；回调校验后显式调用 `verifyOAuth`，成功后回原页面。授权失败不会用旧会话假装成功。
- Client Secret 只保存在 CloudBase，前端不需要 Google 密钥。

## 已完成的控制台修复

原先 Google 返回 `400 redirect_uri_mismatch`，原因是客户端已保存的重定向 URI 列表为空，地址仅填在未提交的表单中。
经用户确认，已在项目 `My Project 35305`（`optimal-analogy-507419-b2`）的「旅行网页」客户端保存以下重定向 URI，控制台显示「OAuth 客户端已保存」：

```text
http://localhost:5173/
https://travel-time-matcher.netlify.app/
```

上述完整地址已加入「已获授权的重定向 URI」（保留末尾 `/`），不是「JavaScript 来源」。原有 JavaScript 来源保留。
CloudBase 控制台另有 `https://testing-traveling-d0d6rjcec95778-1380572506.tcloudbaseapp.com/__auth/` 回调提示；本项目当前 SDK 流程实际将网站根地址作为 Google 回调，因此按真实请求配置。

正式站点 `https://travel-time-matcher.netlify.app/` 已经用户确认并保存到 Google 授权重定向 URI，控制台提示保存成功。CloudBase 的 WEB 安全域名列表已包含 `travel-time-matcher.netlify.app`，无需重复添加。当前代码从网站 origin 和 Vite BASE_URL 生成回调；不要把 `#/auth` 或群组链接作为 Google 重定向 URI。

## 验证

- 前端类型检查及生产构建通过。
- 9 项逻辑测试通过：原页面恢复、禁止外站跳转、随机 state、过期请求、伪造回调、取消授权、兑换失败、成功回调、无会话和匿名会话。
- 浏览器确认伪造回调被拦截，地址栏凭据参数被清理，Google 登录按钮可发起真实请求。
- 真实浏览器验收通过：Google 账号选择 → 基本资料及邮箱授权 → CloudBase 建立会话 → 返回 `#/home`，显示 Google 账号昵称。
- 刷新首页后仍保持登录；页面中的「广场」「我的排期」「我的」恢复为已登录入口。
- 正式站点登录页已读取，当前线上版本尚未显示 Google 登录入口。需要将本地新版部署到 Netlify 后再验收线上 Google 登录；本次未执行部署。

## 接入文件

2026-10-15 发布更新：用户确认正式入口仅使用 `https://travel-time-matcher.netlify.app`。新版已发布（部署 `6ad10156e0dc7c4cec8636e3`），真实 Google 登录后返回群组 7 / 旅行 3，读取既有行程和新版规划 UI 正常。`johnchen.site` 的回调格式调整未保存，用户计划后续收回该域名。

- `src/utils/googleOAuth.ts`：回调检测、state、原页面、错误文案。
- `src/utils/cloudbase.ts`：本次 OAuth 回调禁用自动兑换，由显式校验流程处理。
- `src/stores/auth.ts`：发起及完成 Google 登录。
- `src/router/index.ts`：单次处理回调及返回原页面。
- `src/views/AuthView.vue`：登录按钮与失败重试。
- `src/App.vue`：等待路由完成认证初始化，避免并发读取旧会话。
