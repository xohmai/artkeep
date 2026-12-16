---
name: artkeep
description: 把文件、报告、图表、导出的数据、生成的网页发布到 Artkeep（自托管的团队工件库），拿到能在浏览器里打开的链接，供同事查阅、评论、分享，也供别的 agent 接着用。只要用户想把成果交给别人看或者存档、要把大文件给用户看、问起之前发过的工件、要接着上次的工件继续做，就用这个 skill——哪怕用户没提「Artkeep」，说的是「发上去」「存到库里」「给我个链接」「上次那份报告在哪」。
---

# Artkeep

Artkeep 是团队自己的工件库。文件发布上去之后有一个固定的链接：同事在浏览器里查阅、评论、分享；别的 agent 也能找到它、取出里面的文件接着做。同一个工件可以有多个版本，链接始终指向最新的那一版。

有两套用法，内容相同，哪套能用就用哪套：

- **MCP 工具**：`publish_artifact`、`list_artifacts`、`read_artifact`、`open_artifact`、`set_artifact_visibility`、`share_artifact`、`delete_artifact`、`comment_list`、`comment_create`。
- **命令行**：`artkeep publish`、`list`、`get`、`open`、`visibility`、`share`、`unshare`、`delete`（命令行都支持 `--json`）。

两套都没有时，看文末的「还没装好」。

## 什么时候发布

- 做完了一件值得留存、或者要交给别人看的东西：报告、图表、导出的数据、生成的网页、设计稿、模型输出。别让它只留在这个会话的临时目录里。
- 东西太大或者不适合直接贴进对话：PDF、Word、Excel、几十 MB 的数据。发上去给链接，比把内容倒出来强得多。
- 用户说「发上去」「存一下」「给我个链接」「同步到库里」。

它解决的是「存下来、给人看」，不是「让你读懂内容」：你读不出来的 PDF、图片，发布之后还是读不出来，只是用户能在浏览器里翻看。用户要的是内容的总结时，得另找能读它的工具，别指望发布一遍就知道了。

大小上限默认是单个文件 100 MB、一个版本合计 1 GB、最多 500 个文件（管理员可以调）。超了会在上传前就被拦下，不用先传一遍试。

不要发布的东西：密钥、证书以及没经用户允许的敏感原始数据（发布目录时会自动跳过 `.env`、`.env.local` 这类文件，其余的自己判断，拿不准就先问）。工件支持两种可见范围：`private`（仅创建者和管理员可见，站点默认设置）和 `team`（在团队中对所有登录成员开放）。如果不确定用户是否要公开给全团队，先按默认发布或设为 `private`，需要给同事看时再传 `visibility: "team"` 或调用 `set_artifact_visibility` 对团队开放。

## 发布

MCP：

```json
{ "path": "/path/to/project/dist/report", "title": "2026 年 Q1 销售报告", "tags": ["销售", "季度"], "mainPath": "index.html", "visibility": "team" }
```

- `path` 是本地的文件或目录，**优先传绝对路径**。MCP 服务的相对路径按其允许根目录（`ARTKEEP_MCP_ROOT` 或 MCP 进程启动目录）解析，通常不是当前会话的工作目录；若传相对路径且目录不一致会报「找不到文件或目录」。
- `visibility` 可选：`private`（仅自己和管理员可见）或 `team`（团队可见）；不写则使用站点默认设置。
- 发布目录时里面的文件按相对路径整个保留；是网页之类的多文件成果时，用 `mainPath` 指定默认打开的入口。
- 返回里有 `id`、`url`、`visibility`、`version` 和文件清单。**把 `url` 告诉用户**，这是他们要的东西。

命令行：

```bash
artkeep publish 报告.pdf --title "2026 年 Q1 销售报告" --tag 销售 --tag 季度
artkeep publish 报告.pdf --title "2026 年 Q1 销售报告" --team       # 直接在团队中开放
```

标题写清楚是什么（「2026 年 Q1 销售报告」，不是「report」）；标签写两三个，方便以后按标签找。不写标题时用的是文件名或目录名。

### 追加版本

改好了东西要更新同一个工件时，不要新建一个，给它追加版本——链接不变，看到的人拿到的始终是最新的：

- MCP：`publish_artifact` 带 `artifactId`，`message` 写这一版改了什么。
- 命令行：`artkeep publish <id> <文件或目录> --message "补上了华东的数据"`。

**每次追加都带上 `baseline`**，填你最后一次 `read_artifact` 时看到的 `version`；还没读过就先读一次再发。这期间别人也追加过的话，服务端会拒绝并告诉你线上已经是第几版——重新读一遍、合并对方的改动再发，别硬盖上去。在团队中开放的工件，团队成员都能追加版本（只有删除和调整可见范围限定创建者和管理员），所以这道保险是唯一挡住互相覆盖的东西。

每个版本都是**完整的一份文件**，不是增量：追加时把这个版本的文件全带上，否则旧版本里有、这次没传的文件在新版本里就没有了。原文件还在本地，就把它们和改动一起发；不在本地的话，文本文件可以用 `read_artifact` 读出来写成文件，二进制文件（Word、Excel、PDF、图片）读不回来——这时让用户运行 `artkeep get <id> --out <目录>` 把当前版本下载到本地，改完再发整个目录。

## 接着上次的做

交接或者隔天继续时，三步走：

1. `list_artifacts`，用 `q`（关键词）或 `tag` 找到是哪个。结果里每个工件都带着 `latestVersion`、`mainPath` 和 `url`。
2. `read_artifact`（只给 `id`）拿到它的版本历史、文件清单和评论。
3. 要哪个文件就再读一次，带上 `path`。路径可以只写文件名，对得上唯一一个就行；要看旧版本里的文件加 `version`。

发布新版本之前先看一眼评论：同事会针对某一版留言说哪里要改，那是给你的修改意见。

一个完整的例子——更新别人上个月发的客户流失表：

1. `list_artifacts` `{ "q": "客户流失" }` → 拿到 `id`。
2. `read_artifact` `{ "id": "k3f9x2" }` → 看到最新是 `version: 3`，文件有 `流失明细.csv`、`说明.md`，评论里有一条「口径改成按合同到期日」。
3. `read_artifact` `{ "id": "k3f9x2", "path": "流失明细.csv" }` → 读出数据，按新口径改好。
4. `publish_artifact` `{ "artifactId": "k3f9x2", "path": "/path/to/project/out", "message": "按合同到期日重算了口径", "baseline": 3 }`，`out` 里放着改好的两个文件。
5. 告诉用户：已更新到 v4，链接不变。

读文件时返回两段：第一段是 JSON（路径、版本、大小、有没有被截断），第二段是正文。正文最多给 256 KB，超了会截断并标出 `truncated: true`。PDF、图片、Word 这类二进制文件读不成文本，想看内容用 `open_artifact`，要取回文件用命令行 `artkeep get`。

## 给用户看

- `open_artifact`：在用户的浏览器里打开（可以指定 `version` 和 `path`），返回链接。生成了排版复杂的东西、或者用户要看大文件时用它。
- `set_artifact_visibility`：调整工件在团队内的可见范围——`team`（在团队中开放，所有登录成员可见）或 `private`（仅创建者和管理员可见）。命令行用 `artkeep visibility <id> team|private`。
- `share_artifact`：建一条**不用登录**就能打开的链接，给工件库以外的人或指定对象用（即使工件设为 `private` 也可以创建外链）。因为拿到链接的任何人都能看，先确认用户确实要往外发再建。默认设一个有效期（`expiresDays`，对外发送常用 7 到 30 天），用户明确要长期有效才不设；要口令的用户会说。撤回用 `stop: true`。

## 评论

`comment_list` 看评论，`comment_create` 写评论（不写 `versionNumber` 就是最新的一版）。agent 写的评论会标出来。接手了一个别人的工件、或者发现了数据问题，留言比闷头改掉更有用。

## 删除

`delete_artifact` 删了没法恢复，所有版本、评论、分享链接一起没，而且只有创建者和管理员能删。只在用户明确要求删除时调用，并且带上 `confirm: true`。

## 出错的时候

把工具返回的错误原样告诉用户，里面已经写清楚了原因和下一步。常见的几种：

- **不在允许读取的目录里**：MCP 服务只能读其允许根目录（默认启动目录或 `ARTKEEP_MCP_ROOT`）内的文件。文件在别处的话，让用户把环境变量 `ARTKEEP_MCP_ROOT` 设成更高层目录再重启，或者改用命令行。
- **相对路径找不到文件**：MCP 的相对路径按允许根目录而非当前会话目录解析，直接改传文件的绝对路径即可。
- **线上已经到 vN，你读的是 vM**：有人在你之前追加了版本。重新读一遍再发。
- **密钥没有效**：让用户重新运行 `artkeep login`。

## 还没装好

命令行和 MCP 服务在同一个包里，需要 Node 24 或更新的版本：

```bash
npm install -g artkeep
artkeep login            # 打开浏览器确认；或者 artkeep login --server <地址> --token <密钥>
```

凭证存在 `~/.artkeep`，也可以用环境变量 `ARTKEEP_SERVER` 和 `ARTKEEP_TOKEN` 指定。然后在 agent 的配置里加上 MCP 服务（`command` 填 `artkeep mcp` 的绝对路径也可以）：

```json
{
  "mcpServers": {
    "artkeep": { "command": "artkeep", "args": ["mcp"] }
  }
}
```
