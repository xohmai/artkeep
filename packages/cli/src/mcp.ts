/* 本地 stdio MCP 服务：agent 通过它发布、查阅、评论、分享工件。
   它跑在 agent 所在的机器上，文件由它直接从本地磁盘读取，内容不经过模型。
   标准输出只用来和 agent 通信，任何提示都必须走标准错误。 */

import fs from "node:fs";
import fsPromises from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { ApiError, formatBytes } from "@artkeep/contract";
import type { ArtifactDetail, ArtifactSummary, ArtifactVersion, Comment, UpdateArtifactInput } from "@artkeep/contract/types";
import { ArtkeepClient } from "./api.ts";
import { artifactUrl, contentOf, isPrintable, listArtifacts, locateFile, mergeTags, pickVersion, resolveProjectId, shareUrl } from "./artifacts.ts";
import { openInBrowser } from "./browser.ts";
import { CliError, errorMessage } from "./errors.ts";
import { safeResolveInside } from "./files.ts";
import { publishPaths } from "./publish.ts";

const read = createRequire(import.meta.url);
const { version } = read("../package.json") as { version: string };

/** 读给模型看的文本上限。再大的文件只给开头一段 */
const READ_LIMIT = 256 * 1024;
/** 直接以图片内容块返回给模型的大小上限 */
const READ_IMAGE_LIMIT = 8 * 1024 * 1024;
/** MCP 图片内容块支持的常见位图格式；SVG 当文本读，其余图片按二进制处理 */
const IMAGE_CONTENT_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

export interface McpOptions {
  server: string;
  token: string;
  /** 允许读取的本地目录，默认是启动时的工作目录 */
  root?: string;
}

/* ---------- 结果的形状 ---------- */

const show = (value: unknown): CallToolResult => ({ content: [{ type: "text", text: JSON.stringify(value, null, 2) }] });

const fail = (message: string): CallToolResult => ({ isError: true, content: [{ type: "text", text: message }] });

/** 出错时把原因告诉 agent，而不是让整个调用悬在那里 */
async function attempt(work: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await work();
  } catch (error) {
    return fail(errorMessage(error));
  }
}

const when = (ms: number): string => new Date(ms).toISOString();

const authorOf = (detail: ArtifactDetail, id: string): string => detail.authors[id]?.name ?? "已删除的成员";

function summaryOf(item: ArtifactSummary, server: string) {
  return {
    id: item.id,
    title: item.title,
    description: item.description,
    tags: item.tags,
    project: item.projectName,
    visibility: item.visibility,
    latestVersion: item.latestVersion,
    fileCount: item.fileCount,
    sizeBytes: item.size,
    mainKind: item.mainKind,
    mainPath: item.mainPath,
    creator: item.creatorName,
    updatedAt: when(item.updatedAt),
    url: artifactUrl(server, item.id),
  };
}

const commentOf = (detail: ArtifactDetail) => (comment: Comment) => ({
  id: comment.id,
  versionNumber: comment.versionNumber,
  author: authorOf(detail, comment.authorId),
  byAgent: comment.byAgent,
  createdAt: when(comment.createdAt),
  body: comment.body,
});

/** 按写的先后排。详情里的评论是新的在前（网页上的评论区要这样），留给 agent 读的时候倒回来，读起来才像一段对话 */
function commentsOf(detail: ArtifactDetail): Comment[] {
  return detail.comments
    .map((comment, index) => ({ comment, index }))
    .sort((a, b) => a.comment.createdAt - b.comment.createdAt || b.index - a.index)
    .map((item) => item.comment);
}

function detailOf(detail: ArtifactDetail, version: ArtifactVersion, server: string) {
  const { artifact } = detail;
  return {
    id: artifact.id,
    title: artifact.title,
    description: artifact.description,
    tags: artifact.tags,
    project: detail.projectName,
    visibility: artifact.visibility,
    creator: authorOf(detail, artifact.createdById),
    createdAt: when(artifact.createdAt),
    updatedAt: when(artifact.updatedAt),
    url: artifactUrl(server, artifact.id),
    versions: artifact.versions.map((item) => ({
      number: item.number,
      createdAt: when(item.createdAt),
      author: authorOf(detail, item.authorId),
      source: item.source,
      message: item.message,
      mainPath: item.mainPath,
      fileCount: item.files.length,
    })),
    version: version.number,
    mainPath: version.mainPath,
    files: version.files.map((file) => ({ path: file.path, sizeBytes: file.size, kind: file.kind })),
    comments: commentsOf(detail).map(commentOf(detail)),
  };
}

/* ---------- 能读取本地文件的范围 ---------- */

/** agent 只能发布这个目录里的文件：免得它被网页或文档里的指示带着，把别处的文件传上去 */
function allowedRoot(options: McpOptions): string | null {
  if (process.env.ARTKEEP_MCP_ALLOW_ANY === "1") return null;
  const raw = options.root ?? process.env.ARTKEEP_MCP_ROOT ?? process.cwd();
  try {
    return fs.realpathSync(path.resolve(raw));
  } catch {
    return path.resolve(raw);
  }
}

function guardInside(root: string | null, action = "读取"): (absolutePath: string) => void {
  return (absolutePath) => {
    if (root === null) return;
    const relative = path.relative(root, absolutePath);
    if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      throw new CliError(
        `「${absolutePath}」不在允许${action}的目录里（${root}）。这个服务只能${action}它启动时所在的目录；要换目录，请设置环境变量 ARTKEEP_MCP_ROOT 后重新启动`,
        "outside_root",
      );
    }
  };
}

/** 确认一个准备写入的本地路径在允许根目录里：沿着已存在的路径解析符号链接后再检查 */
function guardWritable(target: string, guard: (absolutePath: string) => void): void {
  let probe = target;
  const tail: string[] = [];
  for (;;) {
    try {
      // 已存在的部分按真实路径（展开符号链接）校验，还不存在的尾部拼回真实路径后面再校验
      const real = fs.realpathSync(probe);
      guard(tail.length > 0 ? path.join(real, ...tail) : real);
      return;
    } catch (error) {
      if (error instanceof CliError) throw error;
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      const parent = path.dirname(probe);
      if (parent === probe) return;
      tail.unshift(path.basename(probe));
      probe = parent;
    }
  }
}

/* ---------- 十一个工具 ---------- */

/** 返回给模型的文件清单最多列这么多 */
const LISTING_LIMIT = 50;

interface DownloadInput {
  id: string;
  path?: string;
  version?: number;
  out: string;
  overwrite?: boolean;
}

/** 把工件里的文件下载到本地目录：按版本内相对路径保存，默认不覆盖已有文件 */
async function downloadArtifactFiles(client: ArtkeepClient, root: string | null, input: DownloadInput) {
  const guard = guardInside(root, "写入");
  const rawOut = input.out.trim();
  if (!rawOut) throw new CliError("请提供要下载到的本地目录 out", "bad_out");
  const outDir = root !== null && !path.isAbsolute(rawOut) ? path.resolve(root, rawOut) : path.resolve(rawOut);
  guardWritable(outDir, guard);
  let outStat: fs.Stats | null = null;
  try {
    outStat = fs.statSync(outDir);
  } catch {
    // 还不存在，下载前创建
  }
  if (outStat && !outStat.isDirectory()) {
    throw new CliError(`下载目标「${outDir}」不是目录。out 需要是一个目录，文件会按版本内相对路径放进去`, "bad_out");
  }

  const detail = await client.get(input.id);
  const version = pickVersion(detail, input.version);
  const files = input.path ? [locateFile(version, input.path)] : version.files;
  if (files.length === 0) throw new CliError(`v${version.number} 里没有文件可以下载`, "empty");

  const targets = files.map((file) => ({ file, target: safeResolveInside(outDir, file.path) }));
  // 先整体检查一遍，避免写到一半才发现冲突或越界
  const conflicts: string[] = [];
  for (const { file, target } of targets) {
    guardWritable(target, guard);
    let stat: fs.Stats | null = null;
    try {
      stat = fs.lstatSync(target);
    } catch {
      // 不存在，可以写
    }
    if (!stat) continue;
    if (stat.isSymbolicLink()) throw new CliError(`「${target}」是符号链接，拒绝写入`, "bad_target");
    if (!stat.isFile()) throw new CliError(`「${target}」已经存在而且不是普通文件`, "bad_target");
    if (!input.overwrite) conflicts.push(file.path);
  }
  if (conflicts.length > 0) {
    const listing = conflicts
      .slice(0, 10)
      .map((item) => `  ${item}`)
      .join("\n");
    const more = conflicts.length > 10 ? `\n  ……还有 ${conflicts.length - 10} 个` : "";
    throw new CliError(
      `这些文件在「${outDir}」里已经存在：\n${listing}${more}\n要覆盖它们，请带上 overwrite: true 再调用一次`,
      "exists",
    );
  }

  await fsPromises.mkdir(outDir, { recursive: true });
  const saved: { path: string; localPath: string; sizeBytes: number }[] = [];
  for (const { file, target } of targets) {
    await fsPromises.mkdir(path.dirname(target), { recursive: true });
    // 建目录后再确认一次，防止中间路径里有指向根目录外的符号链接
    guardWritable(target, guard);
    const tmp = `${target}.artkeep-${process.pid}-${Date.now()}.tmp`;
    try {
      await client.downloadFile(contentOf(file), tmp);
      if (input.overwrite) await fsPromises.rm(target, { force: true });
      await fsPromises.rename(tmp, target);
    } catch (error) {
      await fsPromises.rm(tmp, { force: true }).catch(() => {});
      throw error;
    }
    saved.push({ path: file.path, localPath: target, sizeBytes: file.size });
  }
  return {
    id: detail.artifact.id,
    version: version.number,
    out: outDir,
    fileCount: saved.length,
    files: saved.slice(0, LISTING_LIMIT),
    filesTruncated: saved.length > LISTING_LIMIT,
  };
}

function registerTools(server: McpServer, client: ArtkeepClient, options: McpOptions, root: string | null): void {
  const guard = guardInside(root);
  const id = z.string().describe("工件 ID，形如 k3f9x2");
  const rootScope =
    root !== null
      ? `只能读取允许根目录（${root}）里的文件，请优先传绝对路径（相对路径按 ${root} 而非当前会话工作目录解析）。`
      : "请优先传绝对路径（相对路径按 MCP 进程启动目录解析）。";

  server.registerTool(
    "publish_artifact",
    {
      title: "发布工件",
      description:
        "把本地的一个文件或一个目录发布到 Artkeep 工件库，返回可以在浏览器里打开的链接。" +
        "适合保存报告、图表、导出的数据、生成的网页。目录里的文件按相对路径保留。" +
        "不传 visibility 时按站点默认设置（通常默认 private 仅自己和管理员可见）；需要让同事直接看到时可传 visibility: \"team\"，或发布后调用 set_artifact_visibility。" +
        rootScope +
        "给了 artifactId 就是给已有的工件追加一个新版本：每个版本都是完整的快照，要把这个版本的全部文件都带上；工件的链接不变，始终指向最新的版本。",
      inputSchema: {
        path: z
          .string()
          .min(1)
          .describe(
            root !== null
              ? `要发布的本地文件或目录，优先传绝对路径（允许根目录：${root}；相对路径按该目录而非会话工作目录解析）`
              : "要发布的本地文件或目录，优先传绝对路径（相对路径按 MCP 进程启动目录解析）",
          ),
        artifactId: id.optional().describe("要追加版本的话写工件 ID。不写就是新建工件"),
        title: z.string().max(120).optional().describe("标题。不写就用文件名或目录名"),
        description: z.string().max(500).optional().describe("描述"),
        tags: z.array(z.string()).max(8).optional().describe("标签"),
        project: z.string().max(60).optional().describe("归入哪个项目，还没有的话会新建。不写的话，在 git 仓库里就用仓库所在的目录名"),
        visibility: z.enum(["private", "team"]).optional().describe("新建工件的可见范围：private（仅自己和管理员可见）或 team（在团队中对所有登录成员开放）。不写按站点默认设置"),
        mainPath: z.string().optional().describe("默认打开的文件，版本内的相对路径。不写由服务端挑"),
        message: z.string().max(1000).optional().describe("这个版本的发布说明"),
        baseline: z.number().int().min(1).optional().describe("你上次读到这个工件时的最新版本号。线上已经比它新时会拒绝发布，免得盖掉别人刚追加的版本"),
      },
      annotations: { readOnlyHint: false, idempotentHint: false, openWorldHint: true },
    },
    (input) =>
      attempt(async () => {
        const trimmed = input.path.trim();
        if (!trimmed) return fail("请提供要发布的文件或目录路径");
        const isRel = !path.isAbsolute(trimmed);
        const target = root !== null && isRel ? path.resolve(root, trimmed) : trimmed;
        let published: Awaited<ReturnType<typeof publishPaths>>;
        try {
          published = await publishPaths(client, [target], { ...input, source: "mcp" }, guard);
        } catch (error) {
          if (isRel && error instanceof CliError && error.code === "path_not_found") {
            const resolvedTarget = path.resolve(target);
            const rootLabel = root !== null ? `允许根目录 ${root}` : `MCP 进程目录 ${process.cwd()}`;
            return fail(
              `找不到文件或目录：${resolvedTarget}（传入的是相对路径「${trimmed}」，MCP 按${rootLabel}解析而非当前会话工作目录；请改传绝对路径）`,
            );
          }
          throw error;
        }
        const { artifact, version, size, appended } = published;
        const paths = version.files.map((file) => file.path);
        return show({
          id: artifact.id,
          title: artifact.title,
          visibility: artifact.visibility,
          version: version.number,
          appended,
          mainPath: version.mainPath,
          fileCount: version.files.length,
          sizeBytes: size,
          url: artifactUrl(options.server, artifact.id),
          files: paths.slice(0, LISTING_LIMIT),
          filesTruncated: paths.length > LISTING_LIMIT,
        });
      }),
  );

  server.registerTool(
    "list_artifacts",
    {
      title: "列出工件",
      description:
        "列出自己有权查看的工件（自己的工件 + 团队开放的工件），新的在前。可以按关键词、标签、项目、可见范围筛选。要接着上次的工件继续做，先用它找到是哪一个。",
      inputSchema: {
        q: z.string().optional().describe("关键词：搜标题、描述和标签"),
        tag: z.string().optional().describe("只看带这个标签的工件"),
        project: z.string().optional().describe("只看某个项目，写项目名或 ID"),
        visibility: z.enum(["private", "team"]).optional().describe("按可见范围筛选：private（仅自己可见）或 team（团队可见）"),
        includeAll: z.boolean().optional().describe("仅管理员有效：设为 true 时包含其他成员的私密工件"),
        limit: z.number().int().min(1).max(100).default(30).describe("最多列出多少个"),
        offset: z.number().int().min(0).default(0).describe("从第几个开始，翻页用"),
      },
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    (input) =>
      attempt(async () => {
        const projectId = input.project?.trim() ? await resolveProjectId(client, input.project) : undefined;
        const result = await listArtifacts(
          client,
          { q: input.q, projectId, visibility: input.visibility, includeAll: input.includeAll, limit: input.limit, offset: input.offset },
          input.tag ? [input.tag] : [],
        );
        return show({ total: result.total, items: result.items.map((item) => summaryOf(item, options.server)) });
      }),
  );

  server.registerTool(
    "read_artifact",
    {
      title: "读取工件",
      description:
        "读取一个工件。不给 path 时返回它的信息：标题、标签、版本历史、文件清单，以及评论（包括同事针对某个版本留下的修改意见）。" +
        "给了 path 时返回那个文件的内容：文本文件返回正文（单次最多 256 KiB，用 offset 接着读），常见位图（png/jpeg/webp/gif，≤ 8 MiB）以图片内容块返回，SVG 按文本返回；" +
        "其他二进制文件请用 download_artifact 保存到本地再打开，或者用 open_artifact 在浏览器里查看。每个版本都是完整的文件快照，按版本里的路径取。",
      inputSchema: {
        id,
        path: z.string().optional().describe("版本内的文件路径。给了就返回这个文件的内容"),
        version: z.number().int().min(1).optional().describe("看哪个版本，默认最新的"),
        offset: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe("从第几个字节开始读，默认 0。文件超过单次 256 KiB 上限时，用上一次返回的 nextOffset 接着读"),
      },
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    (input) =>
      attempt(async () => {
        const detail = await client.get(input.id);
        const version = pickVersion(detail, input.version);
        if (!input.path) return show(detailOf(detail, version, options.server));
        const file = locateFile(version, input.path);
        const url = artifactUrl(options.server, detail.artifact.id, { version: version.number, path: file.path });
        const base = { path: file.path, version: version.number, kind: file.kind, sizeBytes: file.size };
        if (file.kind === "image" && IMAGE_CONTENT_TYPES.has(file.contentType)) {
          if (file.size > READ_IMAGE_LIMIT) {
            return fail(
              `「${file.path}」有 ${formatBytes(file.size)}，超过 MCP 直接返回图片的 ${formatBytes(READ_IMAGE_LIMIT)} 上限。请用 download_artifact 保存到本地再查看，或者在浏览器里打开：${url}`,
            );
          }
          const { data } = await client.fileBase64(contentOf(file), READ_IMAGE_LIMIT);
          return {
            content: [
              { type: "text", text: JSON.stringify({ ...base, mimeType: file.contentType }) },
              { type: "image", data, mimeType: file.contentType },
            ],
          };
        }
        if (!isPrintable(file)) {
          return fail(
            `「${file.path}」是 ${file.kind} 类型的文件，MCP 没法直接当成文本读取。请用 download_artifact 保存到本地再打开，或者在浏览器里查看：${url}`,
          );
        }
        const offset = input.offset ?? 0;
        if (offset > 0 && offset >= file.size) {
          return fail(`offset ${offset} 超出文件大小（共 ${file.size} 字节）。从头读请不传 offset，或使用上一次返回的 nextOffset`);
        }
        if (file.size === 0) {
          const meta = { ...base, offset: 0, truncated: false, nextOffset: null };
          return { content: [{ type: "text", text: JSON.stringify(meta) }, { type: "text", text: "" }] };
        }
        const head = await client.fileRange(contentOf(file), offset, READ_LIMIT);
        const meta = { ...base, offset, truncated: head.nextOffset !== null, nextOffset: head.nextOffset };
        // 先一段说明，再一段正文：正文不转义，读起来和原文件一样
        return { content: [{ type: "text", text: JSON.stringify(meta) }, { type: "text", text: head.text }] };
      }),
  );

  server.registerTool(
    "download_artifact",
    {
      title: "下载工件文件",
      description:
        "把工件里的一个文件或整个版本下载到本地目录，返回每个文件的本地路径。文件按版本内的相对路径保存（保留目录结构），之后可以用本地工具打开、编辑。" +
        "out 必填，必须是一个目录，且位于允许根目录内；相对路径按允许根目录解析。" +
        "目标文件已存在时默认拒绝并列出冲突文件，传 overwrite: true 才会覆盖。" +
        "二进制文件（PDF、Office、图片等）或超过 read_artifact 上限的大文件都用它保存到本地。",
      inputSchema: {
        id,
        path: z.string().min(1).optional().describe("版本内的文件路径。不写就下载整个版本"),
        version: z.number().int().min(1).optional().describe("下载哪个版本，默认最新的"),
        out: z
          .string()
          .min(1)
          .describe(
            root !== null
              ? `本地目标目录，优先传绝对路径（必须在允许根目录：${root} 内；相对路径按该目录解析）`
              : "本地目标目录，优先传绝对路径（相对路径按 MCP 进程启动目录解析）",
          ),
        overwrite: z.boolean().optional().describe("目标文件已存在时是否覆盖，默认 false"),
      },
      annotations: { readOnlyHint: false, idempotentHint: false, openWorldHint: false },
    },
    (input) =>
      attempt(async () => {
        const result = await downloadArtifactFiles(client, root, input);
        return show(result);
      }),
  );

  server.registerTool(
    "open_artifact",
    {
      title: "在浏览器里打开工件",
      description: "在用户的浏览器里打开一个工件，适合让用户看排版效果，或者看读不成文本的大文件。打开之后把链接也告诉用户。",
      inputSchema: {
        id,
        version: z.number().int().min(1).optional().describe("打开哪个版本，默认最新的"),
        path: z.string().optional().describe("打开哪个文件，默认是主文件"),
      },
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
    },
    (input) =>
      attempt(async () => {
        // 先读一遍：版本和文件确实存在，链接才是对的
        const detail = await client.get(input.id);
        const version = pickVersion(detail, input.version);
        const file = input.path ? locateFile(version, input.path) : undefined;
        const url = artifactUrl(options.server, detail.artifact.id, { version: version.number, path: file?.path });
        return show({ url, opened: openInBrowser(url), title: detail.artifact.title });
      }),
  );

  server.registerTool(
    "share_artifact",
    {
      title: "分享工件",
      description:
        "创建一条不用登录就能打开的分享链接，始终指向最新的版本，可以设有效期和口令。" +
        "工件默认是私有的，只有用户明确要给别人看时才创建链接。" +
        "stop 为 true 时撤回分享：不给 shareId 就撤回这个工件所有还有效的链接。",
      inputSchema: {
        id,
        stop: z.boolean().optional().describe("要撤回分享时填 true"),
        shareId: z.string().optional().describe("只撤回某一条时写它的分享 ID（创建时返回的 id）"),
        expiresDays: z.number().int().min(1).max(3650).optional().describe("多少天后失效。不写就长期有效"),
        passphrase: z.string().max(64).optional().describe("口令。拿到链接的人要输入它才能看"),
        allowDownload: z.boolean().optional().describe("拿到链接的人能不能下载原件，默认能"),
      },
      annotations: { readOnlyHint: false, idempotentHint: false, openWorldHint: true },
    },
    (input) =>
      attempt(async () => {
        if (input.stop) {
          const detail = await client.get(input.id);
          const now = Date.now();
          const active = detail.shares.filter((share) => share.revokedAt === null && (share.expiresAt === null || share.expiresAt > now));
          const targets = input.shareId ? detail.shares.filter((share) => share.id === input.shareId) : active;
          for (const share of targets) await client.revokeShare(input.id, share.id);
          return show({ revoked: targets.map((share) => ({ id: share.id, url: shareUrl(options.server, share.token) })) });
        }
        const link = await client.share(input.id, {
          expiresDays: input.expiresDays ?? null,
          passphrase: input.passphrase,
          allowDownload: input.allowDownload ?? true,
        });
        return show({
          id: link.id,
          url: shareUrl(options.server, link.token),
          expiresAt: link.expiresAt === null ? null : when(link.expiresAt),
          hasPassphrase: link.hasPassphrase,
          allowDownload: link.allowDownload,
        });
      }),
  );

  server.registerTool(
    "update_artifact",
    {
      title: "更新工件信息",
      description:
        "修改工件的标题、描述、标签、所属项目或可见范围，不生成新版本，也不影响固定链接和已有分享。" +
        "tags 为全量替换（传 [] 可清空）；只想增删单个标签时用 addTags / removeTags（不能与 tags 同时传）。" +
        "description 或 project 传空字符串分别表示清空描述或移出项目。只有创建者和管理员能修改。",
      inputSchema: {
        id,
        title: z.string().min(1).max(120).optional().describe("新的标题（1 到 120 个字）"),
        description: z.string().max(500).optional().describe("新的描述（最多 500 个字；传空字符串清空）"),
        tags: z.array(z.string()).max(8).optional().describe("替换全部标签，最多 8 个（传 [] 清空）；不要与 addTags/removeTags 同用"),
        addTags: z.array(z.string()).optional().describe("要追加的标签"),
        removeTags: z.array(z.string()).optional().describe("要移除的标签（不区分大小写）"),
        project: z.string().max(60).optional().describe("归入指定项目（还没有的话会新建；传空字符串移出项目）"),
        visibility: z.enum(["private", "team"]).optional().describe("目标可见范围：private（仅自己可见）或 team（团队可见）"),
      },
      annotations: { readOnlyHint: false, idempotentHint: true, openWorldHint: false },
    },
    (input) =>
      attempt(async () => {
        if (input.tags !== undefined && (input.addTags !== undefined || input.removeTags !== undefined)) {
          return fail("tags 不能和 addTags 或 removeTags 同时使用");
        }
        const patch: UpdateArtifactInput = {};
        if (input.title !== undefined) patch.title = input.title;
        if (input.description !== undefined) patch.description = input.description;
        if (input.tags !== undefined) patch.tags = input.tags;
        if (input.project !== undefined) patch.projectName = input.project;
        if (input.visibility !== undefined) patch.visibility = input.visibility;

        const needsMerge = input.addTags !== undefined || input.removeTags !== undefined;
        if (!needsMerge && Object.keys(patch).length === 0) {
          return fail("请至少提供一项要修改的内容（title、description、tags、addTags、removeTags、project 或 visibility）");
        }

        let loaded: ArtifactDetail | null = null;
        if (needsMerge) {
          loaded = await client.get(input.id);
          patch.tags = mergeTags(loaded.artifact.tags, input.addTags ?? [], input.removeTags ?? []);
        }

        const artifact = await client.updateArtifact(input.id, patch);

        let projectName: string | null = null;
        if (patch.projectName !== undefined) {
          projectName = (patch.projectName ?? "").trim() || null;
        } else if (artifact.projectId === null) {
          projectName = null;
        } else if (loaded && loaded.artifact.projectId === artifact.projectId) {
          projectName = loaded.projectName;
        } else {
          try {
            projectName = (await client.get(artifact.id)).projectName;
          } catch (error) {
            if (error instanceof ApiError && error.status === 403 && error.code === "missing_scope") {
              projectName = null;
            } else {
              throw error;
            }
          }
        }

        return show({
          id: artifact.id,
          title: artifact.title,
          description: artifact.description,
          tags: artifact.tags,
          project: projectName,
          visibility: artifact.visibility,
          updatedAt: when(artifact.updatedAt),
          url: artifactUrl(options.server, artifact.id),
        });
      }),
  );

  server.registerTool(
    "set_artifact_visibility",
    {
      title: "调整工件可见范围",
      description:
        "调整工件在团队内的可见范围：private（仅创建者和管理员可见）或 team（在团队中对所有登录成员开放）。只有创建者和管理员能调整。",
      inputSchema: {
        id,
        visibility: z.enum(["private", "team"]).describe("目标可见范围：private（仅自己可见）或 team（团队可见）"),
      },
      annotations: { readOnlyHint: false, idempotentHint: true, openWorldHint: false },
    },
    (input) =>
      attempt(async () => {
        const artifact = await client.setVisibility(input.id, input.visibility);
        return show({
          id: artifact.id,
          title: artifact.title,
          visibility: artifact.visibility,
          url: artifactUrl(options.server, artifact.id),
        });
      }),
  );

  server.registerTool(
    "delete_artifact",
    {
      title: "删除工件",
      description: "删除一个工件：所有版本、文件、评论和分享链接一并删除，没法恢复。只有创建者和管理员能删。",
      inputSchema: {
        id,
        // 不设成必填：漏写时让下面的话去引导，比协议层的「缺少参数」清楚
        confirm: z.boolean().optional().describe("删除没法恢复。确定要删的话填 true"),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    (input) =>
      attempt(async () => {
        const { artifact } = await client.get(input.id);
        if (!input.confirm) {
          return fail(`「${artifact.title}」有 ${artifact.versions.length} 个版本，删除后没法恢复。确定要删的话，带上 confirm: true 再调用一次`);
        }
        await client.deleteArtifact(artifact.id);
        return show({ ok: true, id: artifact.id, title: artifact.title });
      }),
  );

  server.registerTool(
    "comment_list",
    {
      title: "查看评论",
      description: "查看一个工件下的评论，包括同事针对某个版本留下的修改意见。发布新版本之前先看一眼。",
      inputSchema: { id },
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    (input) =>
      attempt(async () => {
        const detail = await client.get(input.id);
        const versions = detail.artifact.versions;
        return show({
          id: detail.artifact.id,
          title: detail.artifact.title,
          latestVersion: versions[versions.length - 1]?.number ?? 0,
          comments: commentsOf(detail).map(commentOf(detail)),
        });
      }),
  );

  server.registerTool(
    "comment_create",
    {
      title: "写评论",
      description: "在一个工件下写评论，会标记成 agent 写的。versionNumber 不写就是最新的版本。",
      inputSchema: {
        id,
        body: z.string().min(1).max(10_000).describe("评论内容"),
        versionNumber: z.number().int().min(1).optional().describe("针对哪个版本，默认最新的"),
      },
      annotations: { readOnlyHint: false, idempotentHint: false, openWorldHint: false },
    },
    (input) =>
      attempt(async () => {
        let versionNumber = input.versionNumber;
        if (versionNumber === undefined) {
          const detail = await client.get(input.id);
          versionNumber = detail.artifact.versions[detail.artifact.versions.length - 1]?.number;
        }
        if (versionNumber === undefined) return fail("这个工件还没有版本，没法评论");
        const comment = await client.addComment(input.id, input.body, versionNumber);
        return show({
          id: comment.id,
          versionNumber: comment.versionNumber,
          byAgent: comment.byAgent,
          createdAt: when(comment.createdAt),
          body: comment.body,
        });
      }),
  );
}

function buildInstructions(root: string | null): string {
  const pathHint =
    root !== null
      ? `调用 publish_artifact 时请优先传绝对路径（允许根目录：${root}；若传相对路径，将按该目录而非当前会话工作目录解析）。`
      : "调用 publish_artifact 时请优先传绝对路径（若传相对路径，将按 MCP 进程启动目录解析）。";
  return (
    "Artkeep 是你和团队共用的工件库。文件、文档和数据用 publish_artifact 发布上去之后，可以在浏览器里在线预览、评论和分享；" +
    "新建工件默认按站点设置（通常为 private 仅自己和管理员可见），要让同事直接查阅时可传入 visibility: \"team\" 或用 set_artifact_visibility 对团队开放。" +
    "只需要修改标题、描述、标签或所属项目时用 update_artifact，不用重发版本。" +
    "别的 agent 能用 list_artifacts 找到自己或团队开放的工件、用 read_artifact 读取文本（大文件用 offset 分段）和常见图片，用 download_artifact 把二进制或大文件保存到本地再接着做。" +
    "完成了一件值得留存或要交给别人看的东西时发布它，并把返回的链接告诉用户；发布新版本之前先用 read_artifact 看看有没有新的评论。" +
    pathHint
  );
}

export async function runMcpServer(options: McpOptions): Promise<void> {
  const root = allowedRoot(options);
  const client = new ArtkeepClient({ server: options.server, token: options.token });
  const server = new McpServer({ name: "artkeep", version }, { instructions: buildInstructions(root) });
  registerTools(server, client, options, root);
  // 凭证或者服务端有问题的话早点在标准错误上说一声，不然只会看到每个工具都调用失败
  void client.me().catch((error: unknown) => {
    process.stderr.write(`artkeep mcp: 连不上服务端，或者凭证没有效：${errorMessage(error)}\n`);
  });
  await server.connect(new StdioServerTransport());
}
