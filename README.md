# Artkeep

[官网](https://xohmai.github.io/artkeep-landing/) · **简体中文** · [English](./README.en.md) · [CLI 与 MCP 速查](./docs/reference.md) · [部署与运维](./docs/operations.md) · [版本更新](https://github.com/xohmai/artkeep/releases)

**你和 Agent 的共享工件库。** 把技术文档、代码、数据表和交互网页作为整份工件发布。团队按版本评审留言，Agent 读取反馈后持续更新，固定链接始终指向最新版。

单个工件可包含单文件或完整目录（保留相对路径），浏览器直接预览 Markdown、代码、JSON、PDF、Word、Excel、CSV、图片、音视频及沙箱多文件 HTML。演示文稿与加密 PDF 需下载原件查看。

## 快速开始

> [!TIP]
> **团队已有实例？** 直接向管理员获取站点地址与账号，跳至[发布第一份工件](#发布第一份工件)或[接入 Agent](#接入-agent)。网页上传无需安装 Node.js。

自行部署需要 Git 与 Docker Compose，默认映射宿主机 `8787` 端口：

```bash
git clone https://github.com/xohmai/artkeep.git
cd artkeep
docker compose up -d
curl -fsS --retry 10 --retry-all-errors --retry-delay 1 http://localhost:8787/api/health
```

收到 `{"ok":true}` 后打开 <http://localhost:8787>（远程请换为实际地址）注册账号。

> [!IMPORTANT]
> **第一个注册的账号会成为管理员**，注册完成后公开注册自动关闭。初始化前请限制 `8787` 端口访问，后续在「管理后台 → 成员」添加同事。

单容器内置网页与 API，SQLite、原件和签名密钥全部持久化在 `/data`。反向代理、环境变量与备份恢复见[部署与运维](./docs/operations.md)。

## 发布第一份工件

用一份虚构的 `GET /v1/projects` 接口文档体验完整协作流：[下载示例包](https://xohmai.github.io/artkeep-landing/assets/projects-api.zip)并解压，或直接生成最小示例：

```bash
mkdir -p projects-api/examples
printf '%s\n' '# 项目列表 API' '' '`GET /v1/projects`' '' \
  '将响应中的 `next_cursor` 作为下一次请求的 `cursor`。' > projects-api/api.md
printf '%s\n' '{"items":[{"id":"p1"}],"next_cursor":"p1"}' > projects-api/examples/first.json
```

1. **发布 v1**：点击「上传」拖入 `projects-api` 目录，选 `api.md` 为主文件并发布（默认仅自己可见），保存固定链接。
2. **按版本留言**：切为「团队开放」请同事评审，或自己留一条评论，如「客户端何时停止翻页？请写明 `next_cursor` 为 `null` 的规则并补充末页示例」。
3. **追加 v2**：把链接交给已接入的 Agent，或手动补全 `api.md` 与 `examples/last.json`，在「更多操作 → 追加版本」上传完整目录。
4. **原链接复核**：打开原链接即见 v2 与三份文件，点击旧评论旁的 `v1` 徽章可回看初稿。命令行端到端教程见[接口文档评审](./docs/reference.md#接口文档评审)。

> [!WARNING]
> **每版都是完整快照**：追加版本时必须提交该版的全部文件，漏传文件仅保留在旧版本中。协作更新时请先读取最新版与评论，并传入 `baseline` 防止覆盖他人提交。

## 接入 Agent

| 使用场景 | 推荐方式 | 环境要求 |
| --- | --- | --- |
| 带终端的 Coding Agent | **CLI + Agent Skill** | Node.js ≥ 22.12.0 |
| 无 Node.js 环境 | **Skill 内置 Python 脚本** | Python 3.8+（零外部依赖） |
| 桌面端 / 本地 stdio 客户端 | **本地 MCP 服务** | Node.js ≥ 22.12.0 |

### CLI 与 Skill（推荐）

```bash
npm install -g artkeep
artkeep login --server http://localhost:8787
artkeep whoami
npx skills add xohmai/artkeep
```

### 无 Node.js 环境

获取仓库中的 [Skill 目录](./skills/artkeep/)，向管理员申请 API 密钥并配置环境变量 `ARTKEEP_SERVER`、`ARTKEEP_TOKEN`：

```bash
python3 skills/artkeep/scripts/artkeep_api.py whoami
python3 skills/artkeep/scripts/artkeep_api.py list --limit 3
```

### 本地 MCP 客户端

完成 `artkeep login` 后配置 `artkeep mcp`（默认以进程启动目录为根，跨目录可设 `ARTKEEP_MCP_ROOT`），完整配置与工具清单见 [CLI 与 MCP 速查](./docs/reference.md#mcp)。

接入后先做一次只读验证，再把工件链接和下方指令交给 Agent：

> 读取这份工件的最新版本和评论，补齐分页停止条件与末页示例 `examples/last.json`，保留原有示例。先给我看改动，确认后用刚读到的版本号作 `baseline` 提交完整目录，返回原链接和新版号。

## 权限与分享

- **站内可见范围**：新建默认「仅自己可见」（创建者与管理员可看，管理员可修改全局默认值）；切为「团队开放」后，所有登录成员可查阅、评论、追加版本和分享。
- **公开外链**：免登录且始终指向最新版，可设有效期、口令与下载权限。

> [!WARNING]
> **改回「仅自己可见」不会自动撤回已创建的公开外链。** 如需停止外部访问，请在分享面板单独撤回或运行 `artkeep unshare`。

## 源码开发

需要 Node.js ≥ 24 与 pnpm（版本见 [package.json](./package.json)）：

```bash
pnpm install
pnpm build
pnpm typecheck && pnpm test
pnpm start
```

## 许可证

[Apache-2.0](./LICENSE)
