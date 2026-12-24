# Artkeep

**Artkeep 是个人与团队的私有文件空间。** 把文件或整个目录存到自己的服务器上，换台电脑就能用同一个链接查看。也可以把工件 ID 和版本号交给已接入的 AI，让它从指定版本继续工作。

[官网](https://xohmai.github.io/artkeep-landing/) · [English](./README.en.md) · [快速开始](#快速开始) · [接入 AI](#接入-agent) · [CLI 与 MCP 速查](./docs/reference.md) · [部署与运维](./docs/operations.md) · [版本更新](https://github.com/xohmai/artkeep/releases)

<picture>
  <source media="(max-width: 540px) and (prefers-color-scheme: dark)" srcset="./docs/examples/order-export/review-mobile-dark.webp">
  <source media="(max-width: 540px)" srcset="./docs/examples/order-export/review-mobile-light.webp">
  <source media="(prefers-color-scheme: dark)" srcset="./docs/examples/order-export/review-dark.webp">
  <img src="./docs/examples/order-export/review-light.webp" alt="订单批量导出需求的版本评论。负责人在 v1 提出一万条上限，在 v2 确认修改。">
</picture>

一份**工件**可以是一个文件，也可以是一个目录。把需求文档、Excel 字段表和 HTML 原型一起发布，它们会保留原有目录结构，共用一个固定链接和一个 ID。

- **在浏览器里查看。** 直接预览 Markdown、代码、JSON、PDF、Word、Excel、CSV、图片、音视频和多文件 HTML。HTML 在沙箱中运行。演示文稿和加密 PDF 需下载原件查看。
- **在另一台电脑上继续。** 登录同一站点，按标题或 ID 找到工件，下载单个文件或整个目录。普通链接始终打开最新版，历史版本可以单独取回。
- **让 AI 接手。** 已授权的 Agent 可以通过 CLI 或 MCP 读取原件和评论，按指定版本开展工作，再把成果发布回你的站点。

## 快速开始

**已有站点**　打开你或团队部署的 Artkeep 地址。需要账号时请联系管理员。可以直接[上传文件](#发布第一份工件)，无需安装 Node.js。

**自己部署**　准备 Git、Docker 和 Docker Compose。默认会开放宿主机的 `8787` 端口。**首个注册账号会成为管理员**，请在启动前限制端口访问，完成注册后再向团队开放。

```bash
git clone https://github.com/xohmai/artkeep.git
cd artkeep
docker compose up -d
curl -fsS --retry 10 --retry-all-errors --retry-delay 1 http://localhost:8787/api/health
```

看到 `{"ok":true}` 后，在部署机器上打开 <http://localhost:8787> 注册。公开注册随后自动关闭。管理员可以在「管理后台」的「成员」页添加同事。

跨设备使用时，请配置其他设备能访问的站点地址。使用域名或反向代理时，设置 `ARTKEEP_ORIGIN` 并启用 HTTPS。默认情况下，SQLite 数据库、原件和签名密钥保存在挂载到 `/data` 的数据卷中。详见[部署与运维](./docs/operations.md)。

## 发布第一份工件

1. 在自己的站点点击「上传」，选择文件或拖入目录。多个文件一起发布时，选一个主文件作为默认预览。
2. 填写标题，检查可见范围。个人使用可以选择「仅自己可见」，然后点击「发布」。
3. 保存工件链接或 ID。在另一台电脑上登录同一站点打开链接，或把 ID 交给已接入的 AI。

## 接入 Agent

### 让 AI 帮你接入

如果 AI 能运行终端命令，可以把下面这段话直接发给它。登录时请核对站点和授权码，在浏览器中自行确认。密码和 API 密钥无需发到对话里。

> 请先确认我的 Artkeep 站点地址，检查本机是否已安装并登录 artkeep。需要时安装 npm 包 artkeep，用 `artkeep login --server` 指定我的站点，等我完成浏览器授权。运行 `artkeep whoami` 和 `artkeep list --limit 1` 验证读取权限，只返回站点和账号。

### 手动接入

CLI 和本地 MCP 服务需要 Node.js 22.12 或更高版本。在 Bash 或 Zsh 中运行以下命令，按提示输入你平时登录的站点地址。远程 Agent 需要能从它所在的机器访问该地址。

```bash
npm install -g artkeep &&
  printf 'Artkeep URL: ' && read -r server && [ -n "$server" ] &&
  artkeep login --server "$server" &&
  artkeep whoami && artkeep list --limit 1
```

| 使用环境 | 接下来怎么做 |
| --- | --- |
| 带终端的编程助手 | 在项目目录运行 `npx skills add xohmai/artkeep`，安装 [Agent Skill](./skills/artkeep/) |
| 支持本地 stdio 的客户端 | 按 [MCP 配置](./docs/reference.md#mcp)让客户端启动 `artkeep mcp`，同一系统账号可复用 CLI 登录凭证 |
| 没有 Node.js | 使用 [Python 3.8+ 脚本](./docs/reference.md#python)，通过 `ARTKEEP_SERVER` 和 `ARTKEEP_TOKEN` 提供站点地址和密钥 |

## 订单批量导出案例

[下载示例包](./docs/examples/order-export/order-export.zip?raw=true) 并解压。里面有两版需求、可离线操作的 HTML 原型、Excel 字段表和一份交付材料。个人体验时，可以自己在两个版本下留言。

1. **整理需求。** 让 AI 发布 `v1/`，或在网页上传这个目录。将 `需求文档.md` 设为主文件，保存需求工件的 ID。
2. **确认版本。** 如需团队评审，在「分享」里开启团队访问，把普通链接发给负责人。负责人在 v1 留言，要求单次最多导出 10,000 条。将 `v2/` 追加到同一工件后，负责人用原链接打开原型，检查 10,000 条可提交、10,001 条被拦截，并在 v2 留言确认。
3. **接手开发。** 开发人员把需求 ID 和确认的版本号交给自己的 AI。让它读取 v2 的评论、需求、原型和字段表。即使后来有人发布 v3，也能按确认过的 v2 实现。
4. **交付成果。** 把 `delivery/` 中文档和报告里的 `78szmc` 换成实际需求 ID。将整个目录发布为新工件，主文件选 `测试报告.html`。把两份工件的 ID 和版本号交给测试人员。示例报告只验证原型交互，接口、权限和实际导出文件仍需在业务系统中验收。

用 CLI 复核第 3 步时，输入你自己的需求工件 ID。以下命令读取 v2 评论，并将同一版的全部文件下载到新目录。

```bash
printf 'Artifact ID: ' && read -r id && [ -n "$id" ] &&
  artkeep comment "$id" -v 2 &&
  artkeep get "$id" -v 2 --out ./orders-v2
```

> [!IMPORTANT]
> 每版都是完整快照，漏传的文件只保留在旧版中。让 Agent 追加版本前，先读取最新版和评论，用刚读到的版本号作为 `--baseline`。如果期间有其他人提交，请重新读取并合并改动。可参考[命令行评审示例](./docs/reference.md#接口文档评审)。

## 权限与分享

普通链接和工件 ID 只用于定位文件。访问者和 Agent 都需要相应权限。

| 可见范围 | 谁可以访问 |
| --- | --- |
| 仅自己可见 | 创建者和管理员。站点初始默认使用此设置，管理员可修改默认值 |
| 团队开放 | 站点内所有登录成员都能查看、评论、追加版本和分享 |
| 免登录外链 | 持有有效外链的人可查看最新版。可设置有效期、口令和下载权限 |

**改回「仅自己可见」不会撤回已创建的外链。** 需要停止外部访问时，请在「分享」面板单独撤回，或使用 `artkeep unshare`。

## 源码开发

需要 Node.js 24 或更高版本，pnpm 版本见 [package.json](./package.json)。

```bash
pnpm install
pnpm build
pnpm typecheck && pnpm test
pnpm start
```

## 许可证

[Apache-2.0](./LICENSE)
