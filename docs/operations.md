# Artkeep 部署与运维手册

[使用指南](../README.md) · [CLI 与 MCP 速查](./reference.md) · [反向代理](#反向代理) · [账号与权限](#账号与权限) · [备份与恢复](#备份与恢复) · [升级](#升级) · [排错](#排错)

单容器同时提供网页与 API，SQLite 数据库、原件与签名密钥统一保存在容器 `/data` 卷中。

## 初始化部署

需要 Git 与 Docker Compose。建议在反向代理场景下将端口改为仅监听本机（`127.0.0.1:8787:8787`）。

```bash
git clone https://github.com/xohmai/artkeep.git
cd artkeep
docker compose config --quiet
docker compose up -d
curl -fsS --retry 10 --retry-all-errors --retry-delay 1 http://localhost:8787/api/health
```

> [!IMPORTANT]
> 返回 `{"ok":true}` 后尽快访问站点注册**首位管理员**，公开注册随即自动关闭。开放给团队前，建议先做一次上传、预览与追加版本实测。

如需脱离 Compose 手动运行（已有实例切换方式前先核对[实际数据卷](#确认数据位置)）：

```bash
docker build -t artkeep .
docker run -d --name artkeep --restart unless-stopped \
  -p 127.0.0.1:8787:8787 -v artkeep-data:/data artkeep
```

## 环境变量

修改 Compose `environment` 后执行 `docker compose up -d` 生效：

| 变量 | 默认值与说明 |
| --- | --- |
| `ARTKEEP_ORIGIN` | 未设置。反向代理/自定义域名时填外部源（如 `https://artkeep.example.com`，无子路径），同时用于 Host 校验与 CLI 设备码授权页。 |
| `ARTKEEP_TRUST_PROXY` | 关闭。仅在可信代理后设为 `1`，用于读取 `X-Forwarded-For` / `X-Forwarded-Proto`。 |
| `ARTKEEP_DATA_DIR` | 容器内默认 `/data`，源码运行默认 `apps/server/data`。 |
| `ARTKEEP_SECRET` | 未设置时自动在 `/data/secret` 生成。手动指定需 64 位小写十六进制字符，请妥善单独备份。 |
| `ARTKEEP_QUOTA_BYTES` | 默认读取所在磁盘总量。仅用于后台存储进度条展示，不拦截上传。 |
| `HOST` / `PORT` | 容器默认 `0.0.0.0:8787`（也兼容 `ARTKEEP_PORT`）。 |
| `ARTKEEP_WEB_DIR` | 默认自动查找 `apps/web/dist`，无可用目录时仅提供 API。 |

## 反向代理

在 `docker-compose.yml` 中改为仅绑定本机并声明外部域名：

```yaml
ports:
  - "127.0.0.1:8787:8787"
environment:
  ARTKEEP_DATA_DIR: /data
  ARTKEEP_ORIGIN: https://artkeep.example.com
  ARTKEEP_TRUST_PROXY: "1"
```

Nginx HTTPS `server` 块中转发原始 `Host` 并放宽请求体上限（为默认 1 GiB 整版上传留出余量）：

```nginx
location / {
    proxy_pass http://127.0.0.1:8787;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
    client_max_body_size 1100m;
}
```

生效后通过外部域名依次验证 `/api/health`、网页登录、文件上传和 `artkeep login --server https://artkeep.example.com`。

## 账号与权限

- **成员与管理员**：在「管理后台 → 成员」维护账号，在「系统设置」调整公开注册、新建默认范围和上传上限（默认单文件 100 MiB、整版 1 GiB、500 个文件）。
- **站内可见范围**：「仅自己可见」仅创建者与管理员可访问；「团队开放」对所有登录成员开放查看、评论、追加和分享。
- **公开外链**：免登录指向最新版。**改回仅自己可见不会撤回已有外链**，需在分享面板或用 `artkeep unshare` 单独撤回。

### API 密钥权限

在「管理后台 → API 密钥」为脚本与 Agent 分配独立密钥（创建时仅显示一次，优先绑定普通成员并设有效期）：

| 权限 | 允许操作 |
| --- | --- |
| `read` | 列表、详情、读取与下载原件、读评论、查站点限制。 |
| `publish` | 发布与追加、分享与撤回、调整可见范围与删除（客户端发布前需同时具备 `read`）。 |
| `comment` | 以 Agent 身份发表评论（自动识别最新版需配合 `read`）。 |

密钥轮换顺序：创建新密钥 → 更新环境并重启客户端 → `whoami` 验证 → 后台吊销旧密钥。操作审计可在「操作记录」按类型与成员追溯。

## 备份与恢复

### 确认数据位置

```bash
cid=$(docker compose ps -q artkeep)
docker inspect "$cid" --format '{{range .Mounts}}{{println .Type .Name .Source "->" .Destination}}{{end}}'
```

> [!WARNING]
> Compose 实际卷名通常带项目前缀（如 `artkeep_artkeep-data`），切勿执行 `docker compose down -v`。切换启动方式若出现空库，请立即停写并核对卷名。

### 离线备份

在维护窗口停止写入，使用当前镜像将完整 `/data` 归档到仓库与数据卷之外的目录：

```bash
(
  set -eu
  umask 077
  backup=$(mktemp -d "$HOME/artkeep-backup.XXXXXXXX")
  cid=$(docker compose ps -q artkeep)
  image=$(docker inspect "$cid" --format '{{.Image}}')
  printf '%s\n' "$image" > "$backup/image-id"
  docker compose stop artkeep
  trap 'docker compose start artkeep' EXIT
  docker run --rm --network none --volumes-from "$cid:ro" \
    --entrypoint tar "$image" -C /data -czf - . > "$backup/data.tar.gz"
  tar -tzf "$backup/data.tar.gz" > "$backup/contents.txt"
  printf 'Backup ready: %s/data.tar.gz\n' "$backup"
)
```

确认归档含 `artkeep.db`、`files/` 与 `secret`（如使用外部 `ARTKEEP_SECRET` 需另行加密保存），并将备份同步至异地存储。

### 恢复演练

在隔离环境用全新空卷验证备份（先设置 `backup` 为备份目录绝对路径）：

```bash
(
  set -eu
  : "${backup:?请设置 backup 路径}"
  image=$(<"$backup/image-id")
  restored=$(docker volume create)
  docker run --rm -i --network none --mount "type=volume,src=$restored,dst=/data" \
    --entrypoint tar "$image" -C /data -xzf - < "$backup/data.tar.gz"
  docker run -d -p 127.0.0.1:18787:8787 \
    --mount "type=volume,src=$restored,dst=/data" "$image"
  printf 'Verify at http://127.0.0.1:18787 (volume: %s)\n' "$restored"
)
```

登录演练实例抽查历史版本、附件、评论与权限，确认无误后再用于正式切换（在 Compose 中将卷配置为 `external: true` 并指向已验证卷名）。

## 升级

1. 阅读 [Releases](https://github.com/xohmai/artkeep/releases)，记录当前 `git rev-parse HEAD`、镜像 ID 并完成离线备份。
2. 切换至目标发布标签，保持原 Compose 项目名与数据卷不变。
3. 在维护窗口重建并验证：

```bash
docker compose config --quiet
docker compose up -d --build
curl -fsS --retry 10 --retry-all-errors --retry-delay 1 http://localhost:8787/api/health
```

升级异常时停写并保留现场，切回旧镜像与升级前备份卷恢复，切勿直接用旧代码挂载已迁移数据库。

## 排错

| 现象 | 排查要点 |
| --- | --- |
| 服务未就绪 | 检查 `docker compose ps`、`docker compose logs --tail 100 artkeep`、端口占用与挂载写权限。 |
| 健康检查正常但登录 403 / 授权地址错 | 核对 `ARTKEEP_ORIGIN`、代理转发的 `Host` / `Origin` 及 `ARTKEEP_TRUST_PROXY=1`，调整后重建容器。 |
| 上传被拒 | 区分后台单文件/整版/文件数上限与各层代理的 `client_max_body_size`，核对磁盘余量。 |
| Agent 读不到文件 | 用 `whoami` 确认站点与账号，核对 `read` 权限、工件可见范围及 `ARTKEEP_MCP_ROOT` 绝对路径。 |
| 新版缺文件或基线冲突 | 拉取最新整版快照，结合评论合并后带最新 `baseline` 提交完整目录。 |
