---
name: artkeep
description: 把技术文档、代码示例、数据、图表和生成的网页发布到自托管工件库，返回可在浏览器打开的固定链接。用户要求把成果存档、交付、分享、查看旧工件、按评论更新或接手其他 Agent 的工作时使用，包括“发上去”“存到库里”“给我个链接”“接着上一版改”等说法。
---

# Artkeep Agent Skill

一个工件可包含单文件或完整目录，并持续迭代多版本。固定链接始终打开最新版；回溯历史稿件时指定版本号。对已有成果，优先定位原工件并追加版本。

## 1. 选择接入方式并先做只读验证

1. **带终端 + Node.js ≥ 22.12.0（首选）**：使用 `artkeep` CLI，先执行 `artkeep whoami` 与 `artkeep list --limit 3 --json` 核对实例与账号。
2. **已挂载 MCP**：先调用 `list_artifacts`（`{"limit":3}`）验证。`publish_artifact` 仅允许读取启动目录或 `ARTKEEP_MCP_ROOT` 内文件，优先传绝对路径。
3. **无 Node.js / 未装 CLI**：使用本 Skill 自带的 `python3 <skill目录>/scripts/artkeep_api.py`（仅需 Python 3.8+ 标准库，自动输出 JSON）。将下文 `artkeep` 替换为该脚本并去掉 `--json`。

## 2. 四条硬约束

- **每版都是完整快照**：追加版本必须包含该版全部文件，漏传文件会从新版消失。
- **先读后写 + 基线防覆盖**：追加前必须先读取最新详情与全部评论，将读到的最新版本号作为 `baseline` 提交；若冲突，重新拉取合并后再发，切勿仅调高版本号。
- **默认最小暴露**：用户未明确要求团队开放时，新建传 `--private` / `visibility: "private"`；仅在用户明确要求免登录分享时创建外链（建议设 `--days`）。改回私密**不会**撤回已有外链，撤回需显式调用 `unshare` / `share_artifact(stop: true)`。
- **敏感内容与删除把关**：发布前检查清单，排除凭证、私钥与未授权敏感数据；仅在用户明确要求且核实目标后执行删除（`--yes` / `confirm: true`）。

## 3. 新建工件

整理仅含交付文件的目录并发布：

```bash
artkeep publish projects-api/ --title "项目列表 API" --main api.md --private --json
```

MCP 等价调用 `publish_artifact`：

```json
{
  "path": "/absolute/path/to/workspace/projects-api",
  "title": "项目列表 API",
  "mainPath": "api.md",
  "visibility": "private"
}
```

发布后核对 `id`、`version`、`visibility`、`fileCount`，将固定链接 `url` 与版本号返回给用户。

## 4. 按评审意见更新同一工件

1. **定位与读取**：用 `id` 或 `list --q` 找到目标，读取最新详情与全部评论，按下方规则提取 `baseline`：
   - CLI `artkeep get ID --json`：`Math.max(...versions.map(v => v.number))`
   - MCP `read_artifact` / Python `get ID`：顶层 `version`
2. **拉取完整基线目录**：本地无当前版本副本时下载到新空目录。MCP 用 `download_artifact`（`id`、`out` 必填，可加 `version`、`path`、`overwrite`），CLI/Python 用 `get --out`；大文件或二进制（PDF、Office、图片等）都通过下载后在本地读取，MCP `read_artifact` 的文本单次上限为 256 KiB（用 `nextOffset` 分段）：

```bash
artkeep get "$id" --json > review.json
base=$(node -p 'Math.max(...require("./review.json").versions.map(v => v.number))')
artkeep get "$id" -v "$base" --out ./work --json
```

MCP 等价调用 `download_artifact`：`{"id": "<id>", "version": 2, "out": "/absolute/path/to/work"}`（整个版本按相对路径保存；不传 `path` 即整版）。

3. **修改并提交完整快照**：确认 `./work` 保留未改文件且包含本次修改（需用户确认的先展示 diff），再带基线发布：

```bash
artkeep publish "$id" ./work --main api.md --baseline "$base" --message "补充末页判断和响应示例" --json
```

4. **复核与回报**：确认 `id`、`url` 一致且文件数符合预期，向用户回报原链接、新版本号与修改摘要；需要时用 `comment` / `comment_create` 在新版留一条处理回复。

## 5. 常用协作与排错速查

- **评论 / 打开 / 下载**：`artkeep comment ID [TEXT] [-v N] --json`、`artkeep open ID [-v N] [--path P]`、`artkeep get ID [--path P] --out DIR --json`（MCP：`comment_list`、`comment_create`、`open_artifact`、`download_artifact`、`read_artifact`）。
- **编辑元信息（无需重发版本）**：`artkeep update ID [--title T] [--description D|--clear-description] [--tag|--add-tag|--remove-tag|--clear-tags] [--project P|--clear-project] [--private|--team] --json`（MCP：`update_artifact`）。
- **可见范围与外链**：`artkeep visibility ID team|private`、`artkeep share ID --days 7 [--no-download] [--passphrase]`、`artkeep unshare ID --share SHARE_ID`。
- **首次配置**：Node 环境执行 `npm install -g artkeep && artkeep login --server <地址>`；无 Node 环境通过环境变量 `ARTKEEP_SERVER`、`ARTKEEP_TOKEN` 配置管理员签发的密钥，**不要让用户在对话中粘贴明文密钥**。
- **权限不足**：只读需 `read`，发布需 `read + publish`，写评论需 `comment`；报错时明确指出缺少的权限与下一步操作。
