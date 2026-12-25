# artkeep

Connect to your [Artkeep](https://xohmai.github.io/artkeep-landing/) site from the terminal or a local stdio MCP client. You and your agents can publish folders, retrieve specific versions and read review comments.

[Deploy a server](https://github.com/xohmai/artkeep/blob/main/README.en.md#quick-start) · [简体中文](./README.md) · [Releases](https://github.com/xohmai/artkeep/releases)

Requires **Node.js ≥ 22.12.0** (`comment`, `publish --baseline` and `comments` in `get --json` require v0.2.1+; MCP `download_artifact`, paginated `read_artifact` and image reading require v0.3.0+; `update` / `update_artifact` for editing title, description, tags and project require v0.4.0+).

## Sign in and check access

Run this in Bash or Zsh. Enter the URL of your own Artkeep site when prompted, then authorize the login in your browser. If your team hosts Artkeep, ask your administrator for the URL and an account.

```bash
npm install -g artkeep &&
  printf 'Artkeep URL: ' && read -r server && [ -n "$server" ] &&
  artkeep login --server "$server" &&
  artkeep whoami && artkeep list --limit 3 --json
```

Credentials resolve in order: `--server` / `--token` → `ARTKEEP_SERVER` / `ARTKEEP_TOKEN` → `--config` / `ARTKEEP_CONFIG` / `~/.artkeep`. Use `ARTKEEP_NO_BROWSER=1` on headless machines. `logout` clears the local file only; revoke keys in Admin Settings.

## Commands

All data commands support `--json` (`artkeep mcp` does not). Run `artkeep <command> --help` for full flags.

| Command | Purpose |
| --- | --- |
| `publish PATH...` / `publish ID PATH... --baseline N` | Create an artifact or append a full snapshot. Supports `--title`, `--main`, `--project`, `--tag`, `--message`, `--private` / `--team`. |
| `update ID [metadata flags]` | Update title, description, tags, project or visibility without creating a new version. Supports `--title`, `--description`, `--clear-description`, `--tag` / `--add-tag` / `--remove-tag` / `--clear-tags`, `--project` / `--clear-project`, `--private` / `--team`. |
| `list --q projects` | Search and filter by `--project`, `--kind`, `--tag`, `--visibility`, `--range`, `--sort`, `--limit`, `--all`. |
| `get ID [-v N] [--path P] [--out DIR]` | Inspect JSON metadata, print text (≤ 5 MiB) or download files / full snapshot. |
| `open ID [-v N] [--path P]` | Open a version or file in the browser. |
| `comment ID [TEXT] [-v N]` | List comments or post a comment (defaults to latest version). |
| `visibility ID private\|team` | Change workspace visibility (creator or admin only). |
| `share ID [--days N] [--passphrase] [--no-download]` | Create a public link to the latest version. |
| `unshare ID [--share ID\|URL]` | Revoke one public link, or all active links when omitted. |
| `delete ID [--yes]` | Permanently delete the artifact, all versions, comments and links. |

> [!WARNING]
> **Switching to private leaves public links active.** Revoke them separately with `artkeep unshare`.

## Review an API document

End-to-end Bash walkthrough creating a private v1, commenting and appending v2:

```bash
mkdir -p projects-api/examples
printf '%s\n' '# Projects API' '' '`GET /v1/projects`' '' \
  'Pass `next_cursor` as `cursor` on the next request.' > projects-api/api.md
printf '%s\n' '{"items":[{"id":"p1"}],"next_cursor":"p1"}' > projects-api/examples/first.json

artkeep publish projects-api/ --main api.md --title 'Projects API' --private --json > v1.json
id=$(node -p 'require("./v1.json").id')
artkeep comment "$id" 'Document when pagination stops and add a last-page response.' -v 1
artkeep get "$id" --json > review.json
base=$(node -p 'Math.max(...require("./review.json").versions.map(v => v.number))')

printf '\n%s\n' 'Stop fetching pages when `next_cursor` is `null`.' >> projects-api/api.md
printf '%s\n' '{"items":[{"id":"p2"}],"next_cursor":null}' > projects-api/examples/last.json
artkeep publish "$id" projects-api/ --baseline "$base" --message 'Document the last page' --json
```

> [!NOTE]
> CLI `get ID --json` exposes version numbers via `versions[].number`; MCP `read_artifact` and Python `get` expose a top-level `version`. On a stale baseline, download the latest snapshot with `artkeep get "$id" --out ./latest`, merge and retry.

## Coding agents

- **With Node.js**: install the CLI, then run `npx skills add xohmai/artkeep` in your project.
- **Without Node.js**: grab the [Skill directory](https://github.com/xohmai/artkeep/tree/main/skills/artkeep), set `ARTKEEP_SERVER` and `ARTKEEP_TOKEN`, and run `python3 scripts/artkeep_api.py whoami` (Python 3.8+ stdlib, outputs JSON automatically).

## Local MCP server

Sign in with the CLI under the same OS account and add this entry to your stdio MCP client:

```json
{
  "mcpServers": {
    "artkeep": {
      "command": "artkeep",
      "args": ["mcp"],
      "env": { "ARTKEEP_MCP_ROOT": "/absolute/path/to/workspace" }
    }
  }
}
```

Restart the client and ask it to call `list_artifacts` with `{"limit":3}`. Without `ARTKEEP_MCP_ROOT`, local paths resolve from the MCP startup directory; prefer absolute paths inside the allowed root.

- **Browse & read**: `list_artifacts`, `read_artifact` (text in 256 KiB pages via `nextOffset`; common images up to 8 MiB returned as image content), `download_artifact` (save a file or full snapshot to a local directory inside the allowed root), `open_artifact`.
- **Collaborate**: `comment_list`, `comment_create`.
- **Publish & edit**: `publish_artifact` (`path`, plus `artifactId` and `baseline` to append a full snapshot), `update_artifact` (update title, description, tags, project or visibility without creating a new version).
- **Access & cleanup**: `set_artifact_visibility`, `share_artifact` (`stop: true` to revoke), `delete_artifact` (`confirm: true`).

[Apache-2.0](https://github.com/xohmai/artkeep/blob/main/LICENSE)
