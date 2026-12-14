# 内网部署手册

## 准备

- 一台内网 Linux 机器（建议 4C8G），已装 Docker 与 Docker Compose
- 从运维处领取发布包：`artkeep.image`（离线镜像）与 `docker-compose.yml`
- 规划数据目录：`/data/artkeep`，存放上传的工件与内置数据库

> 注意：数据目录统一放在 `/data/artkeep`。早期版本的手册误写成 `/opt/artkeep/data`，以本版为准；`docker-compose.yml` 里的卷映射必须与之保持一致。

## 启动

```bash
# 解压发布包后，在包目录执行
docker compose up -d

# 查看容器状态与日志
docker compose ps
docker compose logs -f web
```

服务默认监听 3000 端口。

## 反向代理

生产环境建议套一层 Nginx，统一 80 入口并转发到容器端口，方便后续换端口或扩容：

```nginx
server {
    listen 80;
    server_name artkeep.internal.example.com;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        client_max_body_size 200m;
    }
}
```

`client_max_body_size` 必须调大，否则上传大文件会被 Nginx 以 413 拦截，错误还不会出现在应用日志里。

## 验证

```bash
curl http://127.0.0.1:3000/healthz
# 期望输出 {"status":"ok"}
```

浏览器打开 `http://<内网IP>:3000`，用管理员账号登录后能看到工件列表并成功预览一份文档，即视为部署成功。

## 升级

### 升级前

1. 备份数据目录：`tar czf /data/backup/artkeep-$(date +%F).tgz /data/artkeep`
2. 记录当前镜像版本：`docker compose images`
3. 通知团队会有约 1 分钟的预览服务中断

### 执行升级

```bash
docker compose pull        # 在线环境
# 或：用新的 artkeep.image 替换包内镜像文件后 docker compose up -d
docker compose up -d
```

### 升级后

按「验证」一节跑一遍健康检查，并抽查一份最近发布的工件能否正常打开；异常时回滚到上一个镜像 tag 再重启。
