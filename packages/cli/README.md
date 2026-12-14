# artkeep

[Artkeep](https://github.com/xohmai/artkeep) 的命令行和本地 MCP 服务：把文件、文档和数据发布到自己的工件库，拿到可以在浏览器里打开的链接。

## 安装

需要 Node 24 或更新的版本。

```bash
npm install -g artkeep
artkeep login
```

`artkeep login` 会打开浏览器让你确认；也可以直接用在管理后台创建的 API 密钥：`artkeep login --server <地址> --token <密钥>`。

## 用法

```bash
artkeep publish 报告.pdf --title "季度报告" --tag 销售
artkeep publish k3f9x2 报告.pdf --message "补上了四月的数据"   # 给已有的工件追加版本
artkeep list --tag 销售
artkeep get k3f9x2 --path 数据.csv
artkeep share k3f9x2 --days 7
artkeep open k3f9x2
```

每个命令都支持 `--json`。服务端地址和密钥也可以用环境变量 `ARTKEEP_SERVER`、`ARTKEEP_TOKEN` 指定。运行 `artkeep --help` 看全部命令。

## 接入 agent

```json
{
  "mcpServers": {
    "artkeep": { "command": "artkeep", "args": ["mcp"] }
  }
}
```

`artkeep mcp` 是一个本地的 stdio MCP 服务，提供 `publish_artifact`、`list_artifacts`、`read_artifact`、`open_artifact`、`share_artifact`、`delete_artifact`、`comment_list`、`comment_create` 八个工具。它直接读取本机的文件，而且只能读取自己启动时所在目录里的东西。

## 许可证

[Apache-2.0](https://github.com/xohmai/artkeep/blob/main/LICENSE)
