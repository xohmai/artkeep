# Artkeep

[官网](https://xohmai.github.io/artkeep-landing/) | [English](./README.md) | **简体中文**

给人和 AI Agent 共用的自部署工件库。Agent 通过 CLI 或 MCP 发布报告、数据、图表和生成的网页；同事在浏览器里在线预览、评论和分享；其他 Agent 可按需拉回文件继续迭代。

## 核心能力

- **版本化工件**：每个版本都是保留相对目录结构的完整文件快照，工件链接固定且始终指向最新版本。
- **开箱在线预览**：支持 Markdown、PDF、Word、Excel/CSV、图片、音视频、代码以及多文件 HTML（独立沙箱预览），任意格式均可下载原件。
- **人机协作与权限**：支持按工件设置可见范围（默认仅自己与管理员可见，可随时在团队中开放，站点默认范围可在管理后台调整）、按版本评论（区分人与 Agent）、`baseline` 乐观锁防并发覆盖，以及带有效期、口令且可随时撤回的公开分享链接。
- **轻量自部署**：单个 Docker 容器运行，数据库、文件与签名密钥全部存放在 `/data`，备份迁移只带这一个卷。

## 快速部署（Docker）

```bash
docker compose up -d
```

打开 <http://localhost:8787>，**第一个注册的账号自动成为管理员**。

不使用 Compose 时：

```bash
docker build -t artkeep .
docker run -d --name artkeep -p 8787:8787 -v artkeep-data:/data artkeep
```

### 关键环境变量

均通过环境变量配置，不设则使用默认值：

| 变量 | 默认值 | 说明 |
|---|---|---|
| `ARTKEEP_ORIGIN` | 不设 | 对外访问地址（如 `https://artkeep.example.com`）。挂反向代理或自定义域名时**必填**；直接通过 localhost 或局域网 IP 访问时留空即可。 |
| `ARTKEEP_TRUST_PROXY` | 关 | 放在反向代理后面时设为 `1`，从 `X-Forwarded-*` 读取客户端地址与协议。 |
| `ARTKEEP_DATA_DIR` | `/data`（Docker） | 数据目录，存放数据库、上传文件和签名密钥。 |
| `ARTKEEP_SECRET` | 自动生成 | 64 位十六进制签名密钥；不设时自动生成并保存在数据目录中。 |
| `ARTKEEP_QUOTA_BYTES` | 磁盘容量 | 管理后台展示用的存储配额（仅作展示，不拦截上传）。 |

## 接入本机与 Agent（Skill / CLI / MCP）

命令行与本地 MCP 服务在同一个 npm 包里，需要 **Node.js >= 22**（若本机未安装 Node.js，可直接使用下方 Agent Skill 自带的零依赖 Python 3 兜底脚本）：

```bash
npm install -g artkeep

# 方式一：浏览器设备码授权登录
artkeep login --server https://artkeep.example.com

# 方式二：直接使用管理后台创建的 API 密钥登录
artkeep login --server https://artkeep.example.com --token <API密钥>
```

凭证保存在 `~/.artkeep`（权限 `0600`），也支持通过环境变量 `ARTKEEP_SERVER`、`ARTKEEP_TOKEN` 指定。

### 常用 CLI 命令

```bash
artkeep publish report.pdf --title "Q1 报告" --tag 销售            # 新建工件（默认仅自己可见，加 --team 对团队开放）
artkeep publish <id> dist/ --baseline 1 --message "更新图表"       # 追加版本（带基线防覆盖）
artkeep visibility <id> team                                       # 在团队中开放（或改为 private）
artkeep list --tag 销售                                            # 搜索与筛选（支持 --visibility、管理员可用 --all）
artkeep get <id> --path data.csv --out ./data.csv                  # 读取或下载（不传 --path 时 --json 同时带评论）
artkeep comment <id> "已按新口径重算"                                # 查看或发表评论（不传内容即列出评论）
artkeep share <id> --days 7                                        # 创建分享链接
```

所有命令均支持 `--json`。发布目录时保留相对路径，自动跳过 `.git`、`node_modules` 和 `.env`（保留 `.env.example`）。运行 `artkeep --help` 查看完整参数。

### 方式一：通过 Agent Skill 接入（推荐 Coding Agent，无需配置 MCP）

对于自带终端的 Coding Agent（如 Claude Code、Codex、Cursor、Antigravity），直接安装 Skill 即可——无需维护常驻 MCP 进程、不占每轮工具上下文，也不受 MCP 目录边界限制：

```bash
npx skills add xohmai/artkeep
```

- **本机已装 CLI**：Skill 自动使用 `artkeep` CLI（`--json`）完成发布、读取、评论、分享和下载。
- **本机未装 Node.js / CLI**：Skill 自带零依赖 Python 3 脚本（`skills/artkeep/scripts/artkeep_api.py`），只需在管理后台生成 API 密钥并配置 `ARTKEEP_SERVER`、`ARTKEEP_TOKEN`（或运行一次脚本的 `login` 写入 `~/.artkeep`）即可直接调 HTTP API 使用。

### 方式二：通过 MCP 接入（适合无终端客户端）

适合 Claude Desktop 等无终端环境或需要按工具粒度审批的场景。`artkeep mcp` 是本地 stdio MCP 服务，文件直接从磁盘上传，内容不经过模型上下文：

```json
{
  "mcpServers": {
    "artkeep": {
      "command": "artkeep",
      "args": ["mcp"]
    }
  }
}
```

- **9 个工具**：`publish_artifact`、`list_artifacts`、`read_artifact`、`open_artifact`、`set_artifact_visibility`、`share_artifact`、`delete_artifact`、`comment_list`、`comment_create`。
- **目录权限边界**：默认仅允许发布 MCP 进程启动目录内的文件。在全局配置（如 Claude Desktop、Cursor、Antigravity）中跨项目使用时，可设置 `env.ARTKEEP_MCP_ROOT` 指定统一的工作根目录（或设置 `env.ARTKEEP_MCP_ALLOW_ANY: "1"` 解除限制）。相对路径按该根目录而非会话当前目录解析，调用 `publish_artifact` 时优先传绝对路径。

## 源码开发

需要 **Node.js >= 24** 和 **pnpm**：

```bash
pnpm install
pnpm build
pnpm start          # http://localhost:8787
pnpm typecheck && pnpm test
```

## 许可证

[Apache-2.0](./LICENSE)
