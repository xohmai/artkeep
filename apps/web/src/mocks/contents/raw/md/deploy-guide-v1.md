# 内网部署手册

## 准备

- 一台内网 Linux 机器（建议 4C8G），已装 Docker 与 Docker Compose
- 从运维处领取发布包：`artkeep.image`（离线镜像）与 `docker-compose.yml`
- 规划数据目录：`/opt/artkeep/data`，存放上传的工件与内置数据库

## 启动

```bash
# 解压发布包后，在包目录执行
docker compose up -d

# 查看容器状态与日志
docker compose ps
docker compose logs -f web
```

服务默认监听 3000 端口。

## 验证

```bash
curl http://127.0.0.1:3000/healthz
# 期望输出 {"status":"ok"}
```

浏览器打开 `http://<内网IP>:3000`，用管理员账号登录后能看到工件列表并成功预览一份文档，即视为部署成功。
