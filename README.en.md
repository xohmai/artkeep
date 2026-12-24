# Artkeep

**A private file space for individuals and teams, hosted on your own server.** Upload a file or a folder once. Open the same link on another computer, or give an AI assistant the artifact ID and version so it can pick up where you left off.

[Website](https://xohmai.github.io/artkeep-landing/) · [简体中文](./README.md) · [Quick start](#quick-start) · [Connect an agent](#connect-an-agent) · [CLI and MCP](./packages/cli/README.en.md) · [Operations guide](./docs/operations.md) · [Releases](https://github.com/xohmai/artkeep/releases)

<picture>
  <source media="(max-width: 540px) and (prefers-color-scheme: dark)" srcset="./docs/examples/order-export/review-mobile-dark.webp">
  <source media="(max-width: 540px)" srcset="./docs/examples/order-export/review-mobile-light.webp">
  <source media="(prefers-color-scheme: dark)" srcset="./docs/examples/order-export/review-dark.webp">
  <img src="./docs/examples/order-export/review-light.webp" alt="Comments on an order export spec. The reviewer requests a 10,000-order limit on v1 and confirms the change on v2.">
</picture>

An **artifact** can be a single file or a whole folder. Publish a spec, an Excel sheet and an HTML prototype together to give them one link and one ID while preserving their relative paths.

- **Preview files in your browser.** Open Markdown, code, JSON, PDF, Word, Excel, CSV, images, audio and video. Multi-file HTML runs in a sandbox. Download presentations and encrypted PDFs to view them locally.
- **Switch computers.** Sign in to the same site, search by title or ID, and download a file or a whole folder. The permanent link opens the latest version. You can also retrieve an older version.
- **Hand work to an AI assistant.** An authorized agent can use the CLI or MCP to read files and comments, work from a specific version and publish its results back to your site.

## Quick start

**Already have a site?** Open your Artkeep URL. If you need an account, ask your team administrator. You can [upload from the browser](#publish-your-first-artifact) without installing Node.js.

**Hosting your own site?** Install Git, Docker and Docker Compose. The default configuration publishes port `8787`. **The first person to register becomes the administrator.** Restrict access to that port before starting the service and keep it restricted until you register.

```bash
git clone https://github.com/xohmai/artkeep.git
cd artkeep
docker compose up -d
curl -fsS --retry 10 --retry-all-errors --retry-delay 1 http://localhost:8787/api/health
```

When the health check returns `{"ok":true}`, open <http://localhost:8787> on the host and register. Public signup closes automatically. Administrators can add teammates under **Admin / Members**.

For access from other devices, use a server address they can reach. When using a domain or reverse proxy, configure `ARTKEEP_ORIGIN` and HTTPS. By default, the volume mounted at `/data` holds the SQLite database, original files and signing secret. See the [operations guide](./docs/operations.md).

## Publish your first artifact

1. Sign in to your site and click **Upload**. Select a file or drop a folder. For a multi-file upload, choose the main file to preview first.
2. Enter a title and check visibility. Choose **Private** for personal work, then click **Publish**.
3. Save the link or ID. Open the link on another computer signed in to the same site, or give the ID to a connected agent.

## Connect an agent

### Ask your agent to set up access

If your agent can run terminal commands, send it the following request. Check the site and authorization code in your browser before granting access. Keep passwords and API keys out of the conversation.

> Ask me for my Artkeep site URL. Check whether the artkeep CLI is already installed and signed in to that site. If needed, install the artkeep npm package, run `artkeep login --server` with my site URL and wait for me to authorize the login in my browser. Verify read access with `artkeep whoami` and `artkeep list --limit 1`. Report only the site and account.

### Set up access yourself

The CLI and local MCP server require Node.js 22.12 or later. Run this in Bash or Zsh and enter the URL you normally use to sign in. A remote agent must be able to reach it from its own machine.

```bash
npm install -g artkeep &&
  printf 'Artkeep URL: ' && read -r server && [ -n "$server" ] &&
  artkeep login --server "$server" &&
  artkeep whoami && artkeep list --limit 1
```

| Environment | Next step |
| --- | --- |
| Coding agent with a terminal | Run `npx skills add xohmai/artkeep` in your project to install the [Agent Skill](./skills/artkeep/) |
| Local stdio client | Configure the client to run `artkeep mcp` under the same OS account to reuse CLI credentials. See [MCP configuration](./packages/cli/README.en.md#local-mcp-server) |
| No Node.js | Use the [Python 3.8+ script](./skills/artkeep/scripts/artkeep_api.py) with `ARTKEEP_SERVER` and `ARTKEEP_TOKEN` |

## From requirements to delivery

[Download the bulk order export example](./docs/examples/order-export/order-export.zip?raw=true) and unzip it. The sample files are in Chinese. They include two versions of a spec, an offline HTML prototype, an Excel field list and a separate delivery folder. You can try the whole flow on your own by writing the review comments yourself.

1. **Publish the draft.** Ask an agent to publish `v1/` or upload it in the browser. Choose `需求文档.md` as the main file and save the artifact ID.
2. **Confirm a version.** For team review, enable team access and send the regular link to a reviewer. They comment on v1 asking for a limit of 10,000 orders per export. Append the entire `v2/` folder to the same artifact. The reviewer reopens the link, checks that the prototype accepts 10,000 orders and blocks 10,001, then confirms v2 in a comment.
3. **Implement from v2.** The developer gives their own agent the ID and confirmed version. The agent reads the v2 comments, spec, prototype and field list. Specifying v2 keeps the implementation tied to the reviewed version even if someone publishes v3.
4. **Publish the results.** Replace `78szmc` in the documents and report under `delivery/` with your own spec ID. Publish the folder as a new artifact with `测试报告.html` as its main file. Give the tester both IDs and version numbers. The report covers prototype interactions only. Verify the API, permissions and exported file in the actual application.

To reproduce step 3 in the CLI, enter your spec ID. The commands list the comments on v2 and download that version into a new directory.

```bash
printf 'Artifact ID: ' && read -r id && [ -n "$id" ] &&
  artkeep comment "$id" -v 2 &&
  artkeep get "$id" -v 2 --out ./orders-v2
```

> [!IMPORTANT]
> Every version is a complete snapshot. Omitted files remain only in older versions. Before appending, have the agent read the latest version and comments, then pass the version it just read as `--baseline`. If someone else publishes first, fetch the latest files and merge the changes. See the [CLI review walkthrough](./packages/cli/README.en.md#review-an-api-document).

## Visibility and sharing

Regular links and IDs identify an artifact. People and agents still need permission to access it.

| Access | Who can open the artifact |
| --- | --- |
| Private | The creator and administrators. This is the initial default, which administrators can change |
| Team | All signed-in members of the site can view, comment, append versions and share |
| Public link | Anyone with a valid link can open the latest version without signing in. You can set an expiry, a passphrase and download permissions |

**Switching back to private leaves existing public links active.** Revoke them separately in the sharing panel or with `artkeep unshare`.

## Development

Use Node.js 24 or later and the pnpm version specified in [package.json](./package.json).

```bash
pnpm install
pnpm build
pnpm typecheck && pnpm test
pnpm start
```

## License

[Apache-2.0](./LICENSE)
