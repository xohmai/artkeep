---
name: artkeep
description: 把文件、报告、图表、导出的数据、生成的网页发布到 Artkeep（自托管的团队工件库），拿到能在浏览器里打开的链接，供同事查阅、评论、分享，也供别的 agent 接着用。只要用户想把成果交给别人看或者存档、要把大文件给用户看、问起之前发过的工件、要接着上次的工件继续做，就用这个 skill——哪怕用户没提「Artkeep」，说的是「发上去」「存到库里」「给我个链接」「上次那份报告在哪」。
---

# Artkeep

Artkeep 是团队自己的工件库。文件发布上去之后有一个固定的链接：同事在浏览器里查阅、评论、分享；别的 agent 也能找到它、取出里面的文件接着做。同一个工件可以有多个版本，链接始终指向最新的那一版。

## 先选可用的调用方式（三选一，能力等价）

按当前环境选择最顺手的一套，不必强求配置 MCP：

1. **命令行 `artkeep`**（带终端的 Coding Agent 优先，所有命令都支持 `--json`）：
   - 直接在当前工作目录运行，没有 MCP 的目录边界和相对路径问题，也能直接把二进制文件下载到本地。
   - 命令：`publish`、`list`、`get`、`comment`、`visibility`、`open`、`share`、`unshare`、`delete`、`whoami`。
2. **MCP 工具**（当前会话已挂载 `artkeep` MCP 时可用，尤其适合无终端客户端）：
   - 工具：`publish_artifact`、`list_artifacts`、`read_artifact`、`open_artifact`、`set_artifact_visibility`、`share_artifact`、`delete_artifact`、`comment_list`、`comment_create`。
3. **内置零依赖 Python 3 脚本**（本机未安装 Node.js 或未装 `artkeep` CLI 时的兜底方案）：
   - 脚本位于本 Skill 目录下的 `scripts/artkeep_api.py`（纯 Python 3 标准库，零第三方依赖，固定输出 JSON）。
   - 子命令和参数与 `artkeep` CLI 基本一致：`python3 <skill目录>/scripts/artkeep_api.py <子命令> ...`（支持 `login`、`whoami`、`publish`、`list`、`get`、`comment`、`visibility`、`share`、`unshare`、`delete`）。
   - 凭证同样按 `--server`/`--token` > `ARTKEEP_SERVER`/`ARTKEEP_TOKEN` > `~/.artkeep` 读取。

如果三种都未配置凭证，看文末的「还没配置好」。

## 什么时候发布

- 做完了一件值得留存、或者要交给别人看的东西：报告、图表、导出的数据、生成的网页、设计稿、模型输出。别让它只留在这个会话的临时目录里。
- 东西太大或者不适合直接贴进对话：PDF、Word、Excel、几十 MB 的数据。发上去给链接，比把内容倒出来强得多。
- 用户说「发上去」「存一下」「给我个链接」「同步到库里」。

它解决的是「存下来、给人看」，不是「让你读懂内容」：你读不出来的 PDF、图片，发布之后还是读不出来，只是用户能在浏览器里翻看。用户要的是内容的总结时，得另找能读它的工具，别指望发布一遍就知道了。

大小上限默认是单个文件 100 MB、一个版本合计 1 GB、最多 500 个文件（管理员可以调）。超了会在上传前就被拦下，不用先传一遍试。

不要发布的东西：密钥、证书以及没经用户允许的敏感原始数据（发布目录时会自动跳过 `.env`、`.env.local` 这类文件，其余的自己判断，拿不准就先问）。工件支持两种可见范围：`private`（仅创建者和管理员可见，站点默认设置）和 `team`（在团队中对所有登录成员开放）。如果不确定用户是否要公开给全团队，先按默认发布或设为 `private`，需要给同事看时再传 `--team` / `visibility: "team"`，或事后切换为团队开放。

## 发布

**命令行 / 内置脚本**（内置脚本把 `artkeep` 换成 `python3 <skill目录>/scripts/artkeep_api.py`，无需 `--json`）：

```bash
artkeep publish ./dist/report --title "2026 年 Q1 销售报告" --tag 销售 --tag 季度 --main index.html --json
artkeep publish ./报告.pdf --title "2026 年 Q1 销售报告" --team --json   # 直接在团队中开放
```

**MCP**：

```json
{ "path": "/path/to/project/dist/report", "title": "2026 年 Q1 销售报告", "tags": ["销售", "季度"], "mainPath": "index.html", "visibility": "team" }
```

- 标题写清楚是什么（「2026 年 Q1 销售报告」，不是「report」）；标签写两三个，方便以后按标签找。不写标题时用的是文件名或目录名。
- 发布目录时里面的文件按相对路径整个保留；是网页之类的多文件成果时，用 `--main` / `mainPath` 指定默认打开的入口。
- 用 MCP 时 `path` **优先传绝对路径**（MCP 相对路径按 `ARTKEEP_MCP_ROOT` 或 MCP 进程启动目录解析，通常不是当前会话的工作目录）。
- 返回里有 `id`、`url`、`visibility`、`version` 和文件清单。**把 `url` 告诉用户**，这是他们要的东西。

### 追加版本

改好了东西要更新同一个工件时，不要新建一个，给它追加版本——链接不变，看到的人拿到的始终是最新的：

- **命令行 / 内置脚本**：`artkeep publish <id> <文件或目录> --baseline <版本号> --message "补上了华东的数据" --json`
- **MCP**：`publish_artifact` 带 `artifactId`、`baseline` 和 `message`。

**每次追加都带上 `baseline`**，填你最后一次读取工件时看到的 `version`；还没读过就先读一次再发。这期间别人也追加过的话，服务端会拒绝并告诉你线上已经是第几版——重新读一遍、合并对方的改动再发，别硬盖上去。在团队中开放的工件，团队成员都能追加版本（只有删除和调整可见范围限定创建者和管理员），所以这道保险是唯一挡住互相覆盖的东西。

每个版本都是**完整的一份文件**，不是增量：追加时把这个版本的文件全带上，否则旧版本里有、这次没传的文件在新版本里就没有了。原文件还在本地，就把它们和改动一起发；不在本地的话，先用 `artkeep get <id> --out <目录>`（或内置脚本的 `get <id> --out <目录>`）把整个当前版本下载到本地，改完再发整个目录。如果只用 MCP 且只有文本文件，也可以 `read_artifact` 读出来写成文件；遇到 PDF/Word/Excel/图片等二进制文件则必须通过 CLI 或内置脚本下载。

## 接着上次的做

交接或者隔天继续时，三步走（发布新版本之前先看一眼评论，同事会针对某一版留言说哪里要改）：

1. **搜索定位**：
   - CLI / 脚本：`artkeep list --q "客户流失" --json`（也支持 `--tag`、`--project`、`--visibility`、管理员 `--all`）
   - MCP：`list_artifacts` `{ "q": "客户流失" }`
2. **查看版本、文件清单和评论**：
   - CLI / 脚本：`artkeep get <id> --json`（一次返回版本历史、文件清单和按时间正序排列的 `comments`）
   - MCP：`read_artifact` `{ "id": "<id>" }`
3. **取出文件**：
   - 读文本文件：CLI `artkeep get <id> --path 流失明细.csv`（旧版加 `-v <版本号>`）；MCP `read_artifact` 带 `path`（最多返回 256 KB，超出会标出 `truncated: true`）。路径可只写文件名，唯一匹配就行。
   - 下载原件或整个版本：CLI / 脚本 `artkeep get <id> --out ./work`（单文件可加 `--path`）。

一个完整示例（纯 CLI 模式更新别人发的客户流失表）：

```bash
artkeep list --q "客户流失" --json
artkeep get k3f9x2 --json                                        # 看到最新 v3，评论要求改口径
artkeep get k3f9x2 --out ./work --json                           # 下载完整 v3 目录到本地修改
# 修改 ./work/流失明细.csv 后追加版本，带上 baseline=3 防止覆盖
artkeep publish k3f9x2 ./work --baseline 3 --message "按合同到期日重算了口径" --json
```

告诉用户：已更新到 v4，链接不变。

## 可见范围、打开与对外分享

- **调整团队可见范围**（仅创建者和管理员可改）：
  - CLI / 脚本：`artkeep visibility <id> team`（或 `private`）
  - MCP：`set_artifact_visibility` `{ "id": "<id>", "visibility": "team" }`
- **在浏览器打开**：
  - CLI：`artkeep open <id>`（可加 `-v`、`--path`）；MCP：`open_artifact`；内置脚本可直接把返回里的 `url` 告诉用户。
- **创建公开分享链接**（不用登录就能打开，即使工件设为 `private` 也可创建）：
  - CLI / 脚本：`artkeep share <id> --days 7 --json`（可选 `--passphrase <口令>`、`--no-download`）；撤回用 `artkeep unshare <id>`（单条加 `--share <链接或ID>`）。
  - MCP：`share_artifact`（撤回用 `stop: true`）。
  - 因为拿到链接的任何人都能看，**先确认用户确实要往外发再建**。默认设一个有效期（对外发送常用 7 到 30 天），用户明确要长期有效才不设；要口令的用户会说。

## 评论

接手了一个别人的工件、或者发现了数据问题，留言比闷头改掉更有用。agent 写的评论会自动标出来。

- **看评论**：CLI / 脚本 `artkeep comment <id> --json`（可加 `-v <版本号>` 仅看某版）；MCP `comment_list`。
- **写评论**：CLI / 脚本 `artkeep comment <id> "评论内容" --json`（不写 `-v` 默认针对最新版本）；MCP `comment_create`。

## 删除

删除没法恢复，所有版本、评论、分享链接一起没，而且只有创建者和管理员能删。**只在用户明确要求删除时调用**：

- CLI / 脚本：`artkeep delete <id> --yes --json`
- MCP：`delete_artifact` 带 `confirm: true`

## 出错的时候

把工具返回的错误原样告诉用户，里面已经写清楚了原因和下一步。常见的几种：

- **找不到 `artkeep` 命令或没有 Node.js**：直接改用本 Skill 自带的 `python3 <skill目录>/scripts/artkeep_api.py`。
- **不在允许读取的目录里（MCP）**：MCP 服务只能读其允许根目录（默认启动目录或 `ARTKEEP_MCP_ROOT`）内的文件。在带终端的 Agent 中直接改用 `artkeep` CLI 或内置 Python 脚本，或者让用户调大 `ARTKEEP_MCP_ROOT` 再重启 MCP。
- **相对路径找不到文件（MCP）**：改传绝对路径，或改用 CLI。
- **线上已经到 vN，你读的是 vM**：有人在你之前追加了版本。重新读一遍、合并改动后再发。
- **密钥没有效**：让用户重新登录（`artkeep login`），或重新配置 `ARTKEEP_TOKEN`。

## 还没配置好

根据本机环境二选一即可：

### 方式一：本机有 Node.js（>= 22）—— 安装 `artkeep` CLI（推荐）

```bash
npm install -g artkeep
artkeep login --server <服务端地址>            # 浏览器设备码确认；或加 --token <API密钥>
```

凭证存在 `~/.artkeep`（也支持环境变量 `ARTKEEP_SERVER` 和 `ARTKEEP_TOKEN`）。如果使用无终端客户端（如 Claude Desktop），再在 MCP 配置里加上：

```json
{
  "mcpServers": {
    "artkeep": { "command": "artkeep", "args": ["mcp"] }
  }
}
```

### 方式二：本机没有 Node.js —— 直接用内置 Python 3 脚本

请用户去 Artkeep 网页的「管理后台 → API 密钥」创建一把密钥，然后任选一种方式提供凭证：

- 设环境变量：`ARTKEEP_SERVER=https://artkeep.example.com` 和 `ARTKEEP_TOKEN=<API密钥>`
- 或运行一次保存进 `~/.artkeep`：
  ```bash
  python3 <skill目录>/scripts/artkeep_api.py login --server https://artkeep.example.com --token <API密钥>
  ```
