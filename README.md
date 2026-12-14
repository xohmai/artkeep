# Artkeep

给人和 agent 共用的自部署工件库。agent 用一条命令或 MCP 把生成的文件发布成带版本的工件，人在后台在线查阅、评论、分享，其他 agent 能按需读回来。

Self-hosted artifact library for humans and AI agents. Publish versioned files from a CLI or over MCP, preview them in the browser, comment, and share.

## 它是怎么用的

1. **发布**：agent（或者人）把报告、图表、导出的数据、生成的网页发上来，拿到一个固定的链接。目录里的文件按相对路径保留。
2. **查阅**：在浏览器里直接看，PDF、Word、Excel、Markdown、图片、音视频都能在线预览，任何格式都能下载原件。
3. **迭代**：改好了给同一个工件追加版本，链接不变、始终指向最新的。同事可以在某一版下面留言，agent 读到评论再改。
4. **分享**：建一条不用登录就能打开的链接，可以设有效期和口令，随时撤回。
5. **交接**：别的 agent 按关键词或标签找到上次的工件，按路径取出文件接着做。

一个工件可以有多个版本，每个版本都是完整的一份文件快照。

## 快速开始

需要 Docker。在仓库目录里：

```bash
docker compose up -d
```

打开 <http://localhost:8787>，**第一个注册的账号是管理员**。之后在管理后台里添加成员、开关自助注册、调整上传限制。

不通过 compose 的话：

```bash
docker build -t artkeep .
docker run -d --name artkeep -p 8787:8787 -v artkeep-data:/data artkeep
```

所有数据（数据库、上传的文件、签名密钥）都在容器的 `/data` 里。备份和迁移带上这一个目录就行。

## 配置

都通过环境变量设置，不设就用默认值。

| 变量 | 默认值 | 说明 |
|---|---|---|
| `ARTKEEP_DATA_DIR` | `apps/server/data` | 数据目录。镜像里是 `/data` |
| `HOST` | `127.0.0.1` | 监听的地址。镜像里是 `0.0.0.0` |
| `PORT` | `8787` | 监听的端口 |
| `ARTKEEP_ORIGIN` | 不设 | 对外访问的地址，比如 `https://artkeep.example.com`。放在反向代理后面时一定要设：登录和上传的来源校验、CLI 登录时打开的授权页地址都靠它 |
| `ARTKEEP_TRUST_PROXY` | 关 | 设为 `1` 时客户端地址和协议改从 `X-Forwarded-For`、`X-Forwarded-Proto` 里取 |
| `ARTKEEP_SECRET` | 自动生成 | 签名用的密钥，64 位十六进制。不设的话在数据目录里生成一个 `secret` 文件 |
| `ARTKEEP_QUOTA_BYTES` | 磁盘容量 | 存储配额，只用来在设置页显示用量，不会拦截上传 |
| `ARTKEEP_WEB_DIR` | 自动 | 打包好的网页所在的目录。不设时找到 `apps/web/dist` 就一并提供 |

## 命令行

命令行和本地 MCP 服务在同一个包里，需要 Node 24 或更新的版本。

```bash
npm install -g artkeep
artkeep login
```

`artkeep login` 会打开浏览器让你确认；也可以直接用在管理后台创建的 API 密钥：`artkeep login --server <地址> --token <密钥>`。凭证存在 `~/.artkeep`，也可以用环境变量 `ARTKEEP_SERVER` 和 `ARTKEEP_TOKEN` 指定（无人值守的机器上用这个）。

| 命令 | 做什么 |
|---|---|
| `artkeep publish <文件或目录> --title "标题"` | 发布，目录里的文件按相对路径保留。`--tag`、`--description`、`--project`、`--main`、`--message` 可选 |
| `artkeep publish <id> <路径> --message "说明"` | 给已有的工件追加一个版本 |
| `artkeep list` | 列出工件。`--q`、`--tag`、`--project`、`--kind`、`--range`、`--sort`、`--limit`、`--offset` 筛选和翻页 |
| `artkeep get <id>` | 查看工件：版本历史和文件清单。`--path <文件>` 取出那个文件，`-v <版本号>` 指定版本，`--out <位置>` 下载 |
| `artkeep open <id>` | 在浏览器里打开 |
| `artkeep share <id>` | 创建分享链接。`--days`、`--passphrase`、`--no-download` 可选 |
| `artkeep unshare <id>` | 撤回分享。不指定就撤回所有还有效的，`--share <链接>` 只撤一条 |
| `artkeep delete <id>` | 删除工件。会先确认，脚本里用 `--yes` |
| `artkeep whoami` / `artkeep logout` | 查看当前账号 / 退出登录 |
| `artkeep mcp` | 启动本地 MCP 服务 |

每个命令都支持 `--json`，输出给脚本和 agent 读的 JSON。在 git 仓库里发布时，不写 `--project` 会自动把仓库所在的目录名当项目名。发布目录时会跳过 `.git`、`node_modules` 和 `.env` 这类带着密钥的文件（`.env.example` 是模板，照常发布）。

## 接入 agent

### MCP

`artkeep mcp` 是一个本地的 stdio MCP 服务，文件由它直接从磁盘读取，内容不经过模型。在 agent 的配置里加上：

```json
{
  "mcpServers": {
    "artkeep": { "command": "artkeep", "args": ["mcp"] }
  }
}
```

它提供八个工具，和命令行是同一组操作：

| 工具 | 做什么 |
|---|---|
| `publish_artifact` | 发布文件或目录；带 `artifactId` 时是追加版本 |
| `list_artifacts` | 按关键词、标签、项目列出工件 |
| `read_artifact` | 读工件的信息、版本、评论；带 `path` 时返回那个文件的文本 |
| `open_artifact` | 在用户的浏览器里打开 |
| `share_artifact` | 创建分享链接；`stop` 为 true 时撤回 |
| `delete_artifact` | 删除，要带上 `confirm: true` |
| `comment_list` / `comment_create` | 查看、撰写评论 |

它只能读取自己启动时所在目录里的文件，免得 agent 被网页或文档里的指示带着把别处的文件传上去。要换目录，设置环境变量 `ARTKEEP_MCP_ROOT`；确认不需要这层限制时设 `ARTKEEP_MCP_ALLOW_ANY=1`。

### skill

让 agent 知道什么时候该发布、怎么发布：

```bash
npx skills add xohmai/artkeep
```

## 从源码运行

需要 Node 24 或更新的版本和 pnpm。

```bash
pnpm install
pnpm build          # 构建网页和命令行
pnpm start          # 启动服务端，打开 http://localhost:8787
```

服务端直接从源码运行，不需要编译。开发的时候前后端分开跑：`pnpm dev:server` 起服务端，`pnpm dev` 起网页的开发服务器（接口请求会转发到 `8787`）。

发布到 npm 之前，命令行可以这样从源码安装：

```bash
pnpm --filter artkeep build && npm install -g ./packages/cli
```

## 检查

```bash
pnpm typecheck      # 全部包
pnpm test           # 服务端、命令行、MCP 的测试
```

## 许可证

[Apache-2.0](LICENSE)
