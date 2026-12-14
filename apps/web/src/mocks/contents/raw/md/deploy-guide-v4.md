# 内网部署手册

## 准备

- 一台内网 Linux 机器（建议 4C8G），已装 Docker 与 Docker Compose
- 从运维处领取发布包：`artkeep.image`（离线镜像）与 `docker-compose.yml`
- 规划数据目录：`/data/artkeep`，存放上传的工件与内置数据库
- 固定服务端口为 **8080**（本版起统一用 8080，替换旧手册里的 3000）

## 端口与目录清单

| 项目 | 值 | 说明 |
| --- | --- | --- |
| 服务端口 | 8080 | 容器对外端口，反向代理指向这里 |
| 健康检查 | `/healthz` | 返回 `{"status":"ok"}` |
| 数据目录 | `/data/artkeep` | 工件文件与内置数据库，必须落盘 |
| 备份目录 | `/data/backup` | 升级前自动打包到这里 |
| 日志 | `docker compose logs` | 不写宿主机文件，按需导出 |

## 离线导入镜像

内网机器拉不了远端镜像，先在能联网的机器上导出，再拷贝到目标机导入：

```bash
# 联网机器上执行：导出镜像
docker save -o artkeep.image artkeep/web:1.4.0

# 拷贝 artkeep.image 与 docker-compose.yml 到目标机后执行：导入并核对
docker load -i artkeep.image
docker images | grep artkeep
```

`artkeep.image` 约 400 MB，导入大约需要一分钟；版本号以发布邮件里的为准，不要凭记忆手打。

## 启动

```bash
# 在发布包目录执行
docker compose up -d

# 查看容器状态与日志
docker compose ps
docker compose logs -f web
```

服务监听 8080 端口。

## 反向代理

生产环境建议套一层 Nginx，统一 80 入口并转发到容器端口，方便后续换端口或扩容：

```nginx
server {
    listen 80;
    server_name artkeep.internal.example.com;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        client_max_body_size 200m;
    }
}
```

`client_max_body_size` 必须调大，否则上传大文件会被 Nginx 以 413 拦截，错误还不会出现在应用日志里。

## 验证

```bash
curl http://127.0.0.1:8080/healthz
# 期望输出 {"status":"ok"}
```

浏览器打开 `http://<内网IP>:8080`，用管理员账号登录后能看到工件列表并成功预览一份文档，即视为部署成功。

## 升级

### 升级前

1. 备份数据目录：`tar czf /data/backup/artkeep-$(date +%F).tgz /data/artkeep`
2. 记录当前镜像版本：`docker compose images`
3. 通知团队会有约 1 分钟的预览服务中断

### 执行升级

```bash
docker compose pull        # 在线环境
# 或：导入新镜像后（见「离线导入镜像」）执行
docker compose up -d
```

### 升级后

按「验证」一节跑一遍健康检查，并抽查一份最近发布的工件能否正常打开；异常时回滚到上一个镜像 tag 再重启。
