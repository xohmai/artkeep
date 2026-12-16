# Artkeep

[Website](https://xohmai.github.io/artkeep-landing/) · [简体中文](./README.md) · **English** · [CLI and MCP](./packages/cli/README.en.md) · [Operations guide](./docs/operations.md) · [Releases](https://github.com/xohmai/artkeep/releases)

**A self-hosted artifact library for you and your agents.** Publish technical docs, code, datasets and interactive web pages as versioned artifacts. Teammates comment on specific versions; agents read feedback and ship updates at the same permanent URL.

An artifact holds a single file or a complete folder with relative paths intact. Preview Markdown, code, JSON, PDF, Word, Excel, CSV, images, audio, video and sandboxed multi-file HTML directly in the browser. Presentations and encrypted PDFs require downloading the original.

## Quick start

> [!TIP]
> **Already on a team instance?** Get the URL and an account from your admin, then jump to [Publish your first artifact](#publish-your-first-artifact) or [Connect an agent](#connect-an-agent). Browser uploads require no local Node.js.

Self-hosting requires Git and Docker Compose (publishes port `8787` by default):

```bash
git clone https://github.com/xohmai/artkeep.git
cd artkeep
docker compose up -d
curl -fsS --retry 10 --retry-all-errors --retry-delay 1 http://localhost:8787/api/health
```

Once `/api/health` returns `{"ok":true}`, open <http://localhost:8787> (or your actual URL) and register the first account.

> [!IMPORTANT]
> **The first registered account becomes the administrator**, and public signup closes automatically. Restrict port `8787` during setup, then add teammates under Admin → Members.

A single container persists SQLite, uploaded files and the signing secret under `/data`. For reverse proxies, environment variables and backups, see the [Operations guide](./docs/operations.md).

## Publish your first artifact

Try a review loop on a fictional `GET /v1/projects` spec: [download the v1 sample](https://xohmai.github.io/artkeep-landing/assets/projects-api.zip) or create a minimal folder:

```bash
mkdir -p projects-api/examples
printf '%s\n' '# Projects API' '' '`GET /v1/projects`' '' \
  'Pass `next_cursor` as `cursor` on the next request.' > projects-api/api.md
printf '%s\n' '{"items":[{"id":"p1"}],"next_cursor":"p1"}' > projects-api/examples/first.json
```

1. **Publish v1**: Click Upload, drop `projects-api`, pick `api.md` as the main file and publish (private by default). Save the permanent URL.
2. **Comment on v1**: Switch to team visibility for a reviewer or leave a test comment: *"When should pagination stop? Document `next_cursor: null` and add a last-page response."*
3. **Append v2**: Hand the URL to an agent or update `api.md` and add `examples/last.json`, then upload the complete folder via More → Append version.
4. **Verify at the same URL**: Reopen the original link to see v2 and all three files; click the `v1` badge next to the comment to revisit the first draft. See the [CLI walkthrough](./packages/cli/README.en.md#review-an-api-document).

> [!WARNING]
> **Every version is a full snapshot.** Always upload the complete folder—omitted files remain only in older versions. Pass the latest version number as `baseline` to prevent overwriting concurrent updates.

## Connect an agent

| Environment | Recommended setup | Requirement |
| --- | --- | --- |
| Coding agent with terminal | **CLI + Agent Skill** | Node.js ≥ 22.12.0 |
| No Node.js | **Bundled Python script** | Python 3.8+ (stdlib only) |
| Local stdio MCP client | **Local MCP server** | Node.js ≥ 22.12.0 |

### CLI & Skill (Recommended)

```bash
npm install -g artkeep
artkeep login --server http://localhost:8787
artkeep whoami
npx skills add xohmai/artkeep
```

### Python without Node.js

Copy the [Skill directory](./skills/artkeep/), request an API key from your admin and configure `ARTKEEP_SERVER` and `ARTKEEP_TOKEN`:

```bash
python3 skills/artkeep/scripts/artkeep_api.py whoami
python3 skills/artkeep/scripts/artkeep_api.py list --limit 3
```

### Local MCP clients

After signing in with the CLI, configure `artkeep mcp` (set `ARTKEEP_MCP_ROOT` for cross-project publishing). See [CLI and MCP](./packages/cli/README.en.md#local-mcp-server).

Verify read-only access first, then send the artifact URL with this prompt:

> Read the latest version and comments of this artifact. Document the pagination stop condition and add `examples/last.json` while keeping the first example. Show me the diff first; once approved, append the complete folder using the version you read as `baseline`, and return the original URL and new version number.

## Visibility and sharing

- **Workspace access**: New artifacts default to **private** (creator and admins only; default configurable in Admin Settings). **Team** artifacts let all signed-in members view, comment, append and share.
- **Public links**: Open the latest version without login, with optional expiry, passphrase and download toggle.

> [!WARNING]
> **Switching back to private does not revoke existing public links.** Revoke them explicitly in the sharing panel or via `artkeep unshare`.

## Development

Requires Node.js ≥ 24 and pnpm (see [package.json](./package.json)):

```bash
pnpm install
pnpm build
pnpm typecheck && pnpm test
pnpm start
```

## License

[Apache-2.0](./LICENSE)
