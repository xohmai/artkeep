# artkeep

CLI and local MCP server for [Artkeep](https://xohmai.github.io/artkeep-landing/) ([GitHub](https://github.com/xohmai/artkeep) · [中文文档](https://github.com/xohmai/artkeep/blob/main/README.zh-CN.md)) — publish versioned files, reports, datasets, and web bundles to your self-hosted artifact library and share a browser link.

## Install

Requires **Node.js >= 22**:

```bash
npm install -g artkeep
artkeep login --server https://artkeep.example.com
```

`artkeep login` opens your browser for device-code approval, or pass an API key directly: `artkeep login --server <url> --token <api-key>`. Credentials are saved to `~/.artkeep` (or set `ARTKEEP_SERVER` and `ARTKEEP_TOKEN`).

## CLI Usage

```bash
artkeep publish report.pdf --title "Q1 Report" --tag sales          # Private by default; add --team to open to team
artkeep publish <id> dist/ --baseline 1 --message "Updated charts"  # Append version with optimistic lock
artkeep visibility <id> team                                        # Open to team (or set private)
artkeep list --tag sales                                            # Supports --visibility and admin --all
artkeep get <id> --path data.csv --out ./data.csv                   # get --json also includes comments
artkeep comment <id> "Recalculated with new rules"                  # List or post comments
artkeep share <id> --days 7
artkeep open <id>
```

Every command supports `--json`. Run `artkeep --help` for the full list of commands and options.

## Agent Skill (No MCP Required)

For terminal-capable coding agents (Claude Code, Codex, Cursor, Antigravity), install the Skill directly—it drives `artkeep` CLI (or falls back to a bundled zero-dependency Python 3 script when Node.js is unavailable):

```bash
npx skills add xohmai/artkeep
```

## MCP Server (For Non-Terminal Clients)

Add to your AI agent's MCP configuration:

```json
{
  "mcpServers": {
    "artkeep": {
      "command": "artkeep",
      "args": ["mcp"]
    }
  }
}
```

- **Tools**: `publish_artifact`, `list_artifacts`, `read_artifact`, `open_artifact`, `set_artifact_visibility`, `share_artifact`, `delete_artifact`, `comment_list`, `comment_create`.
- **Directory scope**: Reads files directly from disk, restricted to the startup working directory by default. Set `ARTKEEP_MCP_ROOT` to allow a shared workspace root, or `ARTKEEP_MCP_ALLOW_ANY=1` to allow any path. Relative paths resolve against the allowed root (not the agent's session cwd), so prefer passing absolute paths to `publish_artifact`.

## License

[Apache-2.0](https://github.com/xohmai/artkeep/blob/main/LICENSE)
