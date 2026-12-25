# Artkeep CLI 与 MCP 速查

[使用指南](../README.md) · [部署与运维](./operations.md) · [Agent Skill](../skills/artkeep/SKILL.md) · [CLI](#cli) · [MCP](#mcp) · [Python](#python)

CLI 与本地 MCP 共用 `artkeep` 包，要求 **Node.js ≥ 22.12.0**（`comment`、`--baseline` 与 `get --json` 评论字段自 v0.2.1 起支持；MCP 的 `download_artifact`、`read_artifact` 分页与图片读取自 v0.3.0 起支持；`update` / `update_artifact` 编辑标题、描述、标签与项目自 v0.4.0 起支持）。

## 接入方式选型

| 方式 | 适用场景 | 凭证来源 | 详情最新版本号字段 |
| --- | --- | --- | --- |
| **CLI** | 终端开发、CI 脚本、Coding Agent | `artkeep login`（`~/.artkeep`）或环境变量 | `Math.max(...versions.map(v => v.number))` |
| **MCP** | 支持本地 stdio 的桌面/IDE Agent | 复用 CLI 凭证或客户端环境变量 | 顶层 `version` |
| **Python** | 无 Node.js 环境（Python 3.8+） | 环境变量 `ARTKEEP_SERVER` / `ARTKEEP_TOKEN` | 顶层 `version` |

## 登录与验证

在 Bash 或 Zsh 中运行以下命令，按提示输入自己的 Artkeep 站点地址，在浏览器中核对并授权。使用团队站点时，请向管理员获取网址和账号。

```bash
npm install -g artkeep &&
  printf 'Artkeep URL: ' && read -r server && [ -n "$server" ] &&
  artkeep login --server "$server" &&
  artkeep whoami && artkeep list --limit 3 --json
```

凭证优先级：`--server` / `--token` > 环境变量 `ARTKEEP_SERVER` / `ARTKEEP_TOKEN` > `--config` / `ARTKEEP_CONFIG` / `~/.artkeep`（权限 `0600`）。远程无浏览器环境可设 `ARTKEEP_NO_BROWSER=1`。

> [!TIP]
> 自动化场景建议在「管理后台 → API 密钥」按需签发最小权限密钥（`read` / `publish` / `comment`）并由密钥管理工具注入，切勿明文写入仓库或对话。

## CLI

所有业务命令均支持 `--json` 机器可读输出（`artkeep mcp` 除外），参数详情可随时运行 `artkeep <子命令> --help`。

### 核心命令

| 命令 | 说明 |
| --- | --- |
| `artkeep publish PATH...` | 新建工件。单目录保留内部相对路径；支持 `--title`、`--description`、`--project`、`--tag`、`--main`、`--message`、`--private` / `--team`。 |
| `artkeep publish ID PATH... --baseline N` | 追加完整快照。协作更新务必传入刚读到的 `--baseline`。 |
| `artkeep update ID [元信息参数]` | 修改标题、描述、标签、项目或可见范围（不生成新版本）。支持 `--title`、`--description`、`--clear-description`、`--tag` / `--add-tag` / `--remove-tag` / `--clear-tags`、`--project` / `--clear-project`、`--private` / `--team`。 |
| `artkeep list [筛选参数]` | 列表与检索。支持 `--q`、`--project`、`--tag`、`--kind`、`--visibility`、`--range`、`--sort`、`--limit`、`--offset`、`--all`（管理员）。 |
| `artkeep get ID [-v N] [--path P] [--out DIR]` | 查看详情、输出文本（≤ 5 MiB）或下载文件 / 整版快照到目录。 |
| `artkeep open ID [-v N] [--path P]` | 在浏览器打开指定版本或文件。 |
| `artkeep comment ID [TEXT] [-v N]` | 不传正文列出评论；传正文发表评论（默认针对最新版）。 |
| `artkeep visibility ID private\|team` | 调整站内可见范围（仅创建者与管理员可用）。 |
| `artkeep share ID [--days N] [--passphrase] [--no-download]` | 创建免登录公开外链（有效期 1–3650 天，省略则永久）。 |
| `artkeep unshare ID [--share ID\|URL]` | 撤回单条外链；省略 `--share` 撤回全部有效外链。 |
| `artkeep delete ID [--yes]` | 永久删除工件及全部版本、评论与外链（仅创建者与管理员）。 |
| `artkeep logout` | 删除本机凭证文件（服务端密钥需在后台吊销）。 |

> [!NOTE]
> 目录扫描默认跳过符号链接、`.git`、`node_modules` 与 `.env` / `.env.local` 等敏感文件（保留 `.env.example` 等模板）；显式指定文件路径时不过滤。

## 接口文档评审

以下命令在当前实例跑通「发布 v1 → 留言 → 读取基线 → 追加 v2」完整闭环：

```bash
# 1. 准备示例目录（也可直接下载 projects-api.zip 解压）
mkdir -p projects-api/examples
printf '%s\n' '# 项目列表 API' '' '`GET /v1/projects`' '' \
  '将响应中的 `next_cursor` 作为下一次请求的 `cursor`。' > projects-api/api.md
printf '%s\n' '{"items":[{"id":"p1"}],"next_cursor":"p1"}' > projects-api/examples/first.json

# 2. 发布 v1、留言并读取最新基线
artkeep publish projects-api/ --title '项目列表 API' --main api.md --private --json > v1.json
id=$(node -p 'require("./v1.json").id')
artkeep comment "$id" '末页 next_cursor 为 null 请写明并补充示例。' -v 1
artkeep get "$id" --json > review.json
base=$(node -p 'Math.max(...require("./review.json").versions.map(v => v.number))')

# 3. 保留原文件，补齐内容后带基线发布 v2
printf '\n%s\n' '当 `next_cursor` 为 `null` 时，已到最后一页，客户端停止请求。' >> projects-api/api.md
printf '%s\n' '{"items":[{"id":"p2"}],"next_cursor":null}' > projects-api/examples/last.json
artkeep publish "$id" projects-api/ --baseline "$base" --message '补充末页判断和响应示例' --json
```

> [!WARNING]
> **完整快照 + 基线防覆盖**：若 `--baseline` 冲突，请执行 `artkeep get "$id" --out ./latest` 拉取最新整版，结合评论合并改动后再提交；切勿仅调高基线号强推旧稿。

## MCP

先以同一系统账号完成 `artkeep login`，再将以下配置添加到支持本地 stdio 的客户端并重启：

```json
{
  "mcpServers": {
    "artkeep": {
      "command": "artkeep",
      "args": ["mcp"],
      "env": { "ARTKEEP_MCP_ROOT": "/absolute/path/to/workspace" }
    }
  }
}
```

服务默认仅允许读取启动目录内文件；设置 `ARTKEEP_MCP_ROOT` 后相对路径按该目录解析（推荐始终传绝对路径）。配置完毕后让 Agent 调用 `list_artifacts`（`{"limit":3}`）完成只读验证。

### 十一个工具

| 工具 | 核心参数与用途 |
| --- | --- |
| `publish_artifact` | `path`（可选 `artifactId`、`baseline`、`title`、`mainPath`、`message`、`visibility`、`project`、`tags`）— 新建或带基线追加完整快照。 |
| `update_artifact` | `id`（可选 `title`、`description`、`tags`、`addTags`、`removeTags`、`project`、`visibility`）— 修改标题、描述、标签、项目或可见范围，不生成新版本。 |
| `list_artifacts` | （可选 `q`、`tag`、`project`、`visibility`、`includeAll`、`limit`、`offset`）— 检索工件。 |
| `read_artifact` | `id`（可选 `version`、`path`、`offset`）— 读详情/评论，或读单个文件：文本单次 ≤ 256 KiB（用返回的 `nextOffset` 分段读完），`png/jpeg/webp/gif` 图片 ≤ 8 MiB 以图片内容块返回，SVG 按文本返回。 |
| `download_artifact` | `id`、`out`（可选 `version`、`path`、`overwrite`）— 把单个文件或整个版本按相对路径下载到本地目录；`out` 必须在允许根目录内，默认不覆盖已有文件。 |
| `open_artifact` | `id`（可选 `version`、`path`）— 尝试在浏览器打开并返回 URL。 |
| `comment_list` | `id` — 正序列出评论并返回 `latestVersion`。 |
| `comment_create` | `id`、`body`（可选 `versionNumber`）— 发表评论（带 Agent 标记）。 |
| `set_artifact_visibility` | `id`、`visibility`（`private` / `team`）— 调整站内范围。 |
| `share_artifact` | `id`（可选 `expiresDays`、`passphrase`、`allowDownload`、`stop`、`shareId`）— 创建或撤回公开外链。 |
| `delete_artifact` | `id`、`confirm: true` — 永久删除工件。 |

## Python

无 Node.js 环境时直接使用 [Skill 目录](../skills/artkeep/) 内的零依赖脚本（Python 3.8+），默认输出 JSON：

```bash
export ARTKEEP_SERVER="https://artkeep.example.com"
export ARTKEEP_TOKEN="<API密钥>"

python3 skills/artkeep/scripts/artkeep_api.py whoami
python3 skills/artkeep/scripts/artkeep_api.py list --limit 3
```

支持子命令：`login`、`whoami`、`publish`、`update`、`list`、`get`、`comment`、`visibility`、`share`、`unshare`、`delete`（口令需显式传值，删除需传 `--yes`）。
