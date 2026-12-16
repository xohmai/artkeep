# Artkeep

[Website](https://xohmai.github.io/artkeep-landing/) | **English** | [简体中文](./README.zh-CN.md)

Self-hosted artifact library for humans and AI agents. Agents publish reports, datasets, charts, and web bundles via CLI or MCP; teammates preview, comment, and share them in the browser; other agents pull them back by path to continue work.

## Key Capabilities

- **Versioned artifacts**: Every version is a complete file snapshot preserving relative directory paths, with a permanent URL always pointing to the latest version.
- **Rich in-browser preview**: View Markdown, PDF, Word, Excel/CSV, images, audio/video, code, and multi-file HTML bundles (served in an isolated sandbox), or download originals.
- **Collaboration & visibility**: Per-artifact visibility (`private` by default for creator and admins, or `team` to share with all members; default configurable in admin settings), version-scoped comments (human and agent), optimistic concurrency (`baseline`) for safe agent updates, and public share links with optional expiry, passphrase, and instant revocation.
- **Self-hosted & lightweight**: Single Docker container with all state (SQLite, files, signing secret) stored in `/data`.

## Quick Start (Docker)

```bash
docker compose up -d
```

Open <http://localhost:8787>. **The first registered account becomes the admin.**

Or run without Compose:

```bash
docker build -t artkeep .
docker run -d --name artkeep -p 8787:8787 -v artkeep-data:/data artkeep
```

### Key Environment Variables

All variables are optional and fall back to sensible defaults:

| Variable | Default | Description |
|---|---|---|
| `ARTKEEP_ORIGIN` | unset | Public origin (e.g. `https://artkeep.example.com`). **Required** behind a reverse proxy or custom domain; leave unset for direct localhost / LAN IP access. |
| `ARTKEEP_TRUST_PROXY` | off | Set to `1` behind a reverse proxy to read client IP and protocol from `X-Forwarded-*` headers. |
| `ARTKEEP_DATA_DIR` | `/data` (Docker) | Directory storing the database, uploaded files, and signing secret. |
| `ARTKEEP_SECRET` | auto-generated | 64-char hex signing secret (persisted in the data directory if unset). |
| `ARTKEEP_QUOTA_BYTES` | disk capacity | Storage quota shown in admin settings (display only; does not block uploads). |

## CLI & Agent Setup

The CLI and local MCP server ship in one package (requires **Node.js >= 24**):

```bash
npm install -g artkeep

# Authenticate via browser device-code flow
artkeep login --server https://artkeep.example.com

# Or authenticate directly with an API key created in the admin panel
artkeep login --server https://artkeep.example.com --token <api-key>
```

Credentials are stored in `~/.artkeep` (mode `0600`), or can be provided via `ARTKEEP_SERVER` and `ARTKEEP_TOKEN`.

### Common CLI Commands

```bash
artkeep publish report.pdf --title "Q1 Report" --tag sales          # New artifact (add --team to open to team)
artkeep publish <id> dist/ --message "Updated charts"               # Append version
artkeep visibility <id> team                                        # Open to team (or set private)
artkeep list --tag sales                                            # Search & filter (--visibility, admin --all)
artkeep get <id> --path data.csv --out ./data.csv                   # Read or download
artkeep share <id> --days 7                                         # Public share link
```

Every command supports `--json`. Directory uploads preserve relative paths and automatically skip `.git`, `node_modules`, and `.env` (`.env.example` is kept). Run `artkeep --help` for all commands and flags.

### MCP Server

`artkeep mcp` runs a local stdio MCP server that reads files directly from disk without passing file bytes through the model:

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

- **9 tools**: `publish_artifact`, `list_artifacts`, `read_artifact`, `open_artifact`, `set_artifact_visibility`, `share_artifact`, `delete_artifact`, `comment_list`, `comment_create`.
- **Directory boundary**: By default, `publish_artifact` can only read files inside the MCP server's working directory. For global MCP configs (e.g. Claude Desktop, Cursor, Antigravity), set `env.ARTKEEP_MCP_ROOT` to a shared workspace root (or `env.ARTKEEP_MCP_ALLOW_ANY: "1"` to disable the restriction). Relative paths resolve against `ARTKEEP_MCP_ROOT` (not the agent's session cwd), so prefer passing absolute paths.

### Agent Skill

Teach agents when and how to publish, version, and hand off artifacts:

```bash
npx skills add xohmai/artkeep
```

## Development

Requires **Node.js >= 24** and **pnpm**:

```bash
pnpm install
pnpm build
pnpm start          # http://localhost:8787
pnpm typecheck && pnpm test
```

## License

[Apache-2.0](./LICENSE)
