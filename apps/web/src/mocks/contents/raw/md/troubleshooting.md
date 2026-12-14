# 常见问题

## 上传的文件超过 100 MB 就失败

预览服务默认限制单文件 100 MB。内网部署场景下，先把 Nginx 的 `client_max_body_size` 调到 200m 以上，再到管理后台把「单文件上限」改成对应数值——两处要一起改，只改一处会出现「上传进度走完但报错」的现象。

## CSV 预览里中文变成乱码

带 BOM 的 UTF-8 和 GBK 都能自动识别；纯 UTF-8（无 BOM）在部分 Windows 导出场景会被误判成 GBK。优先让上游导出时选「UTF-8 with BOM」，或者本地补一个 BOM：

```bash
printf '\xef\xbb\xbf' | cat - data.csv > data-bom.csv
```

## 首页缩略图一直显示占位图

缩略图是发布时异步生成的，刚发布完的工件先显示占位图属正常。如果超过 10 分钟仍是占位图，进部署目录看一次 worker 日志：

```bash
docker compose logs --tail 100 worker
```

最常见的原因是系统缺少中文字体，渲染出来的是空白图，安装 `fonts-noto-cjk` 后重启 worker 即可恢复。

## 忘记管理员密码怎么办

在部署目录里用一次性命令重置：

```bash
docker compose exec web python manage.py reset-password --user admin
```

执行后终端会打印一个一次性链接，10 分钟内有效，点进去设置新密码。该操作会记入审计日志，无需通知运维即可自助完成。
