# CEMS Travel · Skill + MCP

让你的 AI 读取 CEMS Travel 的最新交换资料与旅行，并把你要求的修改保存回同一个账号。

**当前状态：本地测试版。** 本仓库发布接入包；正式网站的 MCP 服务尚未部署。下载 Skill 不等于完成账号连接。网页上的独立登录、权限选择和后端校验才会授予访问权限。

[下载完整接入包](https://github.com/LouiesLearningdata/cems-travel-mcp/raw/refs/heads/main/downloads/cems-travel-mcp.zip) · [仅下载 Skill](https://github.com/LouiesLearningdata/cems-travel-mcp/raw/refs/heads/main/downloads/cems-travel-skill.zip)

## 快速开始（Codex / Claude Desktop / Cursor 等本机 AI 工具）

需要 Node.js 20.18 或更新版本，且 CEMS 本地测试网站正在运行。

```sh
git clone https://github.com/LouiesLearningdata/cems-travel-mcp.git
cd cems-travel-mcp
npm ci
npm run login
```

浏览器会打开网页授权入口。登录你的账号后，勾选允许的内容，再点击允许。预算读取、旅行修改默认不勾选。登录密码与连接凭据无需粘贴到 AI 对话里。

本地测试账号由本地网站提供，不是通用正式账号。默认 MCP 地址为 `http://127.0.0.1:8788/mcp`。连接其他环境时，通过 `CEMS_MCP_URL` 指定运营方提供的真实服务地址；远程地址必须使用 HTTPS。

确认连接：

```sh
node bin/cems-travel.mjs status
node bin/cems-travel.mjs tools
```

### 安装 Skill

把 `skills/cems-travel` 整个目录放进你所用 AI 工具的 Skill 目录。例如 Codex 使用 `~/.codex/skills/cems-travel`。重新打开会话后，用 `$cems-travel` 调用。其他 AI 工具按其自己的 Skill 支持方式安装。ChatGPT 的 MCP 连接不是通过安装这个文件完成。

### 配置 MCP

在支持 stdio MCP 的桌面 AI 工具里加入以下配置，将路径替换为本机下载位置：

```json
{
  "mcpServers": {
    "cems-travel": {
      "command": "node",
      "args": ["/absolute/path/cems-travel-mcp/bin/cems-travel.mjs", "stdio"],
      "env": {"CEMS_MCP_URL": "http://127.0.0.1:8788/mcp"}
    }
  }
}
```

`stdio` 标准输出仅传输 MCP 消息。OAuth 凭据按 MCP 地址分别存放在本机 `~/.config/cems-travel`，文件权限为仅当前用户可读写。登录流程会校验 state、PKCE 和服务来源。

## 可以做什么

| 权限 | 工具与用途 |
| --- | --- |
| `profile:read` | `get_exchange_profile`：本人确认的学校、城市、交换月份、兴趣与心愿 |
| `trips:read` | `list_my_trips` / `get_trip` / `get_place_catalog`：本人有权限的旅行、当前版本与地点资料 |
| `availability:read` | `get_my_busy_times`：本人的忙碌时间槽，不含课程名称和备注；未核对课表不当成空闲 |
| `budget:read` | 在本人资料和旅行读取结果中附带预算 |
| `trips:write` | `create_trip` / `update_trip_preferences` / `save_itinerary_candidate`：创建私人旅行、保存偏好和候选路线 |

写入使用当前旅行版本和原有团队编辑权限。候选路线会保存到真实后端；正式行程仍由用户在网页确认应用。当前创建工具支持瑞士、维也纳与巴塞罗那，其他城市可以继续在网页创建。工具不购买票、不读取私人旅行日记或上传照片、不读取其他成员的私人课表。

可试着说：

> 查看我的交换城市和旅行心愿。先问我几个选择题，再为我创建一个瑞士周末旅行。把推荐景点解释给我，等我选好后保存候选路线，发给我网页确认链接。

## ChatGPT 云端连接

ChatGPT 需要你账号/工作区支持自定义 MCP，并能访问公开 HTTPS MCP 地址或受支持的安全隧道。本机 `127.0.0.1` 无法直接从云端访问。本次按要求只实现本地服务，没有启动公开隧道或部署正式后台。

正式接入时需先部署支持正式账号登录的 HTTPS MCP 服务，再按 [OpenAI 官方说明](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) 添加自定义 MCP，完成网页 OAuth 授权。此 README 不提供尚未存在的正式端点。

## 撤销与重试

- 网页：**使用指南与 AI 工具 → 已授权工具 → 撤销连接**，立即拒绝后续读写。
- 命令行：`node bin/cems-travel.mjs logout`，撤销授权并删除本机凭据。
- 本地服务重启会失效所有连接，重新运行 `login`。测试会话到期后不能继续读写。
- 遇到版本冲突时重新读取旅行；候选保存成功不代表已应用，更不代表已订票。
- 安装 Skill 的 AI 工具与 MCP 客户端的能力各不相同。先以 `status` 成功、工具实际返回资料作为已连接的依据。

## 开发验证

```sh
npm test
```

本仓库只有公开连接器与 Skill，不包含用户数据、服务密钥、正式账号凭据或内部 Agent 配置。
