# artkeep

通过命令行或本地 stdio MCP 服务连接你的 [Artkeep](https://xohmai.github.io/artkeep-landing/) 站点。你和 AI 都可以发布目录、按版本取回文件和查看评论。

[部署服务端](https://github.com/xohmai/artkeep#快速开始) · [完整速查](https://github.com/xohmai/artkeep/blob/main/docs/reference.md) · [English](./README.en.md) · [版本更新](https://github.com/xohmai/artkeep/releases)

要求 **Node.js ≥ 22.12.0**（`comment`、`publish --baseline` 与 `get --json` 评论字段自 v0.2.1 起支持；MCP 的 `download_artifact`、`read_artifact` 分页与图片读取自 v0.3.0 起支持；`update` / `update_artifact` 编辑标题、描述、标签与项目自 v0.4.0 起支持）。

## 安装与登录

在 Bash 或 Zsh 中运行以下命令，按提示输入自己的 Artkeep 站点地址，在浏览器中核对并授权。使用团队站点时，请向管理员获取网址和账号。

```bash
npm install -g artkeep &&
  printf 'Artkeep URL: ' && read -r server && [ -n "$server" ] &&
  artkeep login --server "$server" &&
  artkeep whoami && artkeep list --limit 3 --json
```

凭证按顺序读取：`--server` / `--token` → 环境变量 `ARTKEEP_SERVER` / `ARTKEEP_TOKEN` → `--config` / `ARTKEEP_CONFIG` / `~/.artkeep`。无浏览器环境可设 `ARTKEEP_NO_BROWSER=1`。

## 常用命令

所有数据命令均支持 `--json`（`artkeep mcp` 除外），完整参数见 `artkeep <命令> --help`。

| 命令 | 说明 |
| --- | --- |
| `publish PATH...` / `publish ID PATH... --baseline N` | 新建工件或带基线追加完整快照。支持 `--title`、`--main`、`--project`、`--tag`、`--message`、`--private` / `--team`。 |
| `update ID [元信息参数]` | 修改标题、描述、标签、项目或可见范围，不生成新版本。支持 `--title`、`--description`、`--clear-description`、`--tag` / `--add-tag` / `--remove-tag` / `--clear-tags`、`--project` / `--clear-project`、`--private` / `--team`。 |
| `list --q projects` | 检索与筛选，支持 `--project`、`--kind`、`--tag`、`--visibility`、`--range`、`--sort`、`--limit`、`--all`。 |
| `get ID [-v N] [--path P] [--out DIR]` | 查看详情、输出文本（≤ 5 MiB）或下载文件 / 整版快照。 |
| `open ID [-v N] [--path P]` | 在浏览器打开指定版本或文件。 |
| `comment ID [TEXT] [-v N]` | 列出评论或针对指定版本发表评论（默认最新版）。 |
| `visibility ID private\|team` | 调整站内可见范围（仅创建者与管理员）。 |
| `share ID [--days N] [--passphrase] [--no-download]` | 创建免登录公开外链。 |
| `unshare ID [--share ID\|URL]` | 撤回单条或全部有效外链。 |
| `delete ID [--yes]` | 永久删除工件及全部版本、评论与外链。 |

> [!WARNING]
> **每版均为完整快照**，追加时需提交全部文件；**改回仅自己可见不会自动撤回公开外链**，需使用 `artkeep unshare` 单独撤回。

## 接入 Coding Agent

- **有 Node.js**：安装并登录 CLI 后，在项目中执行 `npx skills add xohmai/artkeep`。
- **无 Node.js**：获取仓库中的 [Skill 目录](https://github.com/xohmai/artkeep/tree/main/skills/artkeep)，设置 `ARTKEEP_SERVER` 与 `ARTKEEP_TOKEN` 后使用内置 Python 3.8+ 脚本（`python3 scripts/artkeep_api.py whoami`）。

## 本地 MCP 服务

先用同一系统账号完成 `artkeep login`，再在支持本地 stdio 的客户端添加配置并重启：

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

配置后先让 Agent 调用 `list_artifacts`（`{"limit":3}`）完成只读验证。未设 `ARTKEEP_MCP_ROOT` 时仅允许从启动目录读取文件，优先传绝对路径。

- **检索与查看**：`list_artifacts`、`read_artifact`（文本单次 256 KiB、按 `nextOffset` 分段；常见图片 ≤ 8 MiB 直接返回）、`download_artifact`（把文件或整版下载到允许根目录内的本地目录）、`open_artifact`
- **评审协作**：`comment_list`、`comment_create`
- **发布与更新**：`publish_artifact`（追加时传 `artifactId` 与 `baseline`）、`update_artifact`（修改标题、描述、标签、项目或可见范围，不生成新版本）
- **权限与清理**：`set_artifact_visibility`、`share_artifact`、`delete_artifact`

[Apache-2.0](https://github.com/xohmai/artkeep/blob/main/LICENSE)
