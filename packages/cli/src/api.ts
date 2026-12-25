/* Artkeep 服务端的 HTTP 客户端，供 CLI 和 MCP 共用。
   身份靠 Bearer 令牌（API 密钥），没有 Cookie 也就不存在跨站冒用的问题。 */

import fs from "node:fs";
import fsPromises from "node:fs/promises";
import path from "node:path";
import { ApiError, formatBytes } from "@artkeep/contract";
import type {
  Artifact,
  ArtifactDetail,
  Comment,
  DeviceAuthorization,
  DevicePollResult,
  LibraryMeta,
  ListResult,
  ShareLink,
  UpdateArtifactInput,
  User,
  Visibility,
} from "@artkeep/contract/types";
import { CliError } from "./errors.ts";

export interface ClientOptions {
  server: string;
  token?: string;
  /** 供测试注入 fetch */
  fetch?: typeof fetch;
}

export interface PublishInput {
  title: string;
  description?: string;
  tags?: string[];
  projectName?: string;
  visibility?: Visibility;
  mainPath?: string | null;
  message?: string;
  baseline?: number | null;
  source?: "cli" | "mcp";
}

export interface UploadFile {
  /** 版本内的相对路径 */
  path: string;
  /** 本地磁盘上的路径 */
  absPath: string;
  size: number;
}

export interface UploadProgress {
  /** 0 到 1 */
  fraction: number;
  sentBytes: number;
  totalBytes: number;
}

export interface LoginOptions {
  /** 自报的名字，会出现在网页授权页和密钥列表里 */
  clientName: string;
  /** 拿到登录码之后调用一次 */
  onCode?: (info: DeviceAuthorization) => void;
  /** 每次轮询前调用，参数是还要等多少秒 */
  onWait?: (seconds: number) => void;
  /** 用来取消等待 */
  signal?: AbortSignal;
}

const segment = encodeURIComponent;

export class ArtkeepClient {
  readonly server: string;
  private readonly token: string | undefined;
  private readonly fetchImpl: typeof fetch;

  constructor(options: ClientOptions) {
    this.server = options.server.replace(/\/+$/, "");
    this.token = options.token;
    this.fetchImpl = options.fetch ?? fetch;
  }

  /* ---------- 基础请求 ---------- */

  /** 服务端拒绝时的错误。带着密钥还被拒，说明密钥本身有问题，直接把话说明白 */
  private async failure(response: Response): Promise<ApiError> {
    let parsed: { error?: { code?: string; message?: string } } | null = null;
    try {
      parsed = (await response.json()) as { error?: { code?: string; message?: string } };
    } catch {
      // 没有可读的 JSON 就用默认提示
    }
    const code = parsed?.error?.code ?? "error";
    if (response.status === 401 && this.token && code === "unauthorized") {
      return new ApiError(401, "这把密钥没有效：可能写错了、过期了，或者被吊销了。请重新运行 artkeep login", "bad_token");
    }
    return new ApiError(response.status, parsed?.error?.message ?? `请求没有成功（HTTP ${response.status}）`, code);
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    const init: RequestInit = { method, headers };
    if (body instanceof FormData) init.body = body;
    else if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.server}/api${path}`, init);
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : String(cause);
      throw new CliError(`连不上服务端 ${this.server}：${reason}`, "offline");
    }
    if (!response.ok) throw await this.failure(response);
    return (await response.json()) as T;
  }

  private requireToken(): void {
    if (!this.token) throw new CliError("还没有登录 Artkeep。请先运行 artkeep login", "not_logged_in");
  }

  private getJson<T>(path: string): Promise<T> {
    this.requireToken();
    return this.request<T>("GET", path);
  }

  private postJson<T>(path: string, body: unknown = {}): Promise<T> {
    this.requireToken();
    return this.request<T>("POST", path, body);
  }

  private patchJson<T>(path: string, body: unknown = {}): Promise<T> {
    this.requireToken();
    return this.request<T>("PATCH", path, body);
  }

  private deleteJson<T>(path: string): Promise<T> {
    this.requireToken();
    return this.request<T>("DELETE", path);
  }

  /** 原样取回文件内容的响应，交给调用方决定是读成文本还是写到磁盘。给了 range 就只取那一段字节 */
  private async fetchFile(fileId: string, range?: { offset: number; length: number }): Promise<Response> {
    this.requireToken();
    const headers: Record<string, string> = { Authorization: `Bearer ${this.token}` };
    if (range) headers.Range = `bytes=${range.offset}-${range.offset + range.length - 1}`;
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.server}/api/files/${segment(fileId)}/content`, {
        headers,
      });
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : String(cause);
      throw new CliError(`连不上服务端 ${this.server}：${reason}`, "offline");
    }
    if (!response.ok) throw await this.failure(response);
    return response;
  }

  /* ---------- 登录 ---------- */

  /** 用已有的令牌确认它属于谁、还有没有效 */
  me(): Promise<{ user: User; key: { prefix: string; name: string; expiresAt: number | null } | null }> {
    return this.getJson("/auth/me");
  }

  /** 发起设备码登录。这一步不用登录 */
  async startDeviceLogin(clientName: string): Promise<DeviceAuthorization> {
    return this.request<DeviceAuthorization>("POST", "/auth/device", { clientName });
  }

  private pollDevice(deviceCode: string): Promise<DevicePollResult> {
    return this.request<DevicePollResult>("POST", "/auth/device/poll", { deviceCode });
  }

  /** 设备码登录的完整流程：发起 → 等用户在网页上确认 → 轮询拿到密钥 */
  async login(options: LoginOptions): Promise<LoginResult> {
    const started = await this.startDeviceLogin(options.clientName);
    options.onCode?.(started);
    const interval = Math.max(1, started.interval || 5);
    const deadline = Date.now() + Math.max(interval, started.expiresIn || 600) * 1000;

    for (;;) {
      options.onWait?.(interval);
      await sleep(interval, options.signal);
      let result: DevicePollResult;
      try {
        result = await this.pollDevice(started.deviceCode);
      } catch (error) {
        // 轮询太快：服务端让慢一点，等一个周期再试
        if (error instanceof ApiError && error.status === 429 && error.code === "slow_down") continue;
        if (error instanceof ApiError && error.status === 410) throw new CliError(error.message, "expired");
        throw error;
      }
      if (result.status === "approved") {
        if (!result.secret) throw new CliError("服务端没有返回密钥，请重新运行 artkeep login", "no_secret");
        // 用新密钥确认一下它是谁的
        const checked = await new ArtkeepClient({ server: this.server, token: result.secret, fetch: this.fetchImpl }).me();
        return { server: this.server, token: result.secret, user: checked.user, keyPrefix: result.key?.prefix ?? checked.key?.prefix ?? "" };
      }
      if (result.status === "denied") throw new CliError("你在网页上拒绝了这次登录", "denied");
      if (result.status === "expired" || Date.now() > deadline) throw new CliError("登录请求已经过期，请重新运行 artkeep login", "expired");
    }
  }

  /* ---------- 发布 ---------- */

  /** 组装发布请求：meta 字段排在最前面，之后每个文件各占一段，段名就是它在版本里的路径 */
  private async buildForm(input: PublishInput, files: UploadFile[]): Promise<FormData> {
    if (files.length === 0) throw new CliError("至少需要一个文件", "empty");
    const meta: Record<string, unknown> = {
      title: input.title,
      description: input.description ?? "",
      tags: input.tags ?? [],
      projectName: input.projectName ?? "",
      mainPath: input.mainPath ?? null,
      message: input.message ?? "",
      source: input.source ?? "cli",
    };
    if (input.visibility !== undefined) meta.visibility = input.visibility;
    if (input.baseline !== undefined && input.baseline !== null) meta.baseline = input.baseline;
    const form = new FormData();
    form.append("meta", JSON.stringify(meta));
    for (const file of files) {
      // 文件按句柄流式读取，整个目录不会都堆在内存里
      const blob = await fs.openAsBlob(file.absPath);
      form.append(file.path, blob, path.posix.basename(file.path));
    }
    return form;
  }

  /** 新建工件并发第一个版本 */
  async publish(input: PublishInput, files: UploadFile[]): Promise<Artifact> {
    this.requireToken();
    return this.request<Artifact>("POST", "/artifacts", await this.buildForm(input, files));
  }

  /** 给已有工件追加一个版本。每个版本都是完整的文件快照 */
  async appendVersion(artifactId: string, input: PublishInput, files: UploadFile[]): Promise<Artifact> {
    this.requireToken();
    return this.request<Artifact>("POST", `/artifacts/${segment(artifactId)}/versions`, await this.buildForm(input, files));
  }

  /* ---------- 读取与管理 ---------- */

  meta(): Promise<LibraryMeta> {
    return this.getJson("/meta");
  }

  list(query: ListQuery = {}): Promise<ListResult> {
    const search = new URLSearchParams();
    if (query.q?.trim()) search.set("q", query.q.trim());
    if (query.projectId) search.set("projectId", query.projectId);
    if (query.creatorId) search.set("creatorId", query.creatorId);
    if (query.kinds?.length) search.set("kinds", query.kinds.join(","));
    if (query.visibility) search.set("visibility", query.visibility);
    if (query.includeAll) search.set("includeAll", "1");
    if (query.range) search.set("range", query.range);
    if (query.sort) search.set("sort", query.sort);
    if (query.offset !== undefined) search.set("offset", String(query.offset));
    if (query.limit !== undefined) search.set("limit", String(query.limit));
    const text = search.toString();
    return this.getJson<ListResult>(`/artifacts${text ? `?${text}` : ""}`);
  }

  get(id: string): Promise<ArtifactDetail> {
    return this.getJson(`/artifacts/${segment(id.trim().toLowerCase())}`);
  }

  updateArtifact(id: string, patch: UpdateArtifactInput): Promise<Artifact> {
    return this.patchJson(`/artifacts/${segment(id.trim().toLowerCase())}`, patch);
  }

  setVisibility(id: string, visibility: Visibility): Promise<Artifact> {
    return this.updateArtifact(id, { visibility });
  }

  async deleteArtifact(id: string): Promise<void> {
    await this.deleteJson<{ ok: true }>(`/artifacts/${segment(id.trim().toLowerCase())}`);
  }

  /* ---------- 评论 ---------- */

  comments(id: string): Promise<Comment[]> {
    return this.getJson(`/artifacts/${segment(id.trim().toLowerCase())}/comments`);
  }

  addComment(id: string, body: string, versionNumber: number): Promise<Comment> {
    return this.postJson(`/artifacts/${segment(id.trim().toLowerCase())}/comments`, { body, versionNumber });
  }

  /* ---------- 分享 ---------- */

  share(id: string, options: ShareOptions = {}): Promise<ShareLink> {
    return this.postJson(`/artifacts/${segment(id.trim().toLowerCase())}/shares`, {
      expiresDays: options.expiresDays ?? null,
      passphrase: options.passphrase ?? null,
      allowDownload: options.allowDownload ?? true,
    });
  }

  revokeShare(id: string, shareId: string): Promise<ShareLink> {
    return this.deleteJson(`/artifacts/${segment(id.trim().toLowerCase())}/shares/${segment(shareId)}`);
  }

  /* ---------- 文件内容 ---------- */

  /** 把文本类文件读成字符串。超过上限的不读，让调用方改用下载 */
  async fileText(fileId: string, maxBytes: number): Promise<string> {
    const response = await this.fetchFile(fileId);
    const declared = Number(response.headers.get("content-length") ?? "0");
    if (declared > maxBytes) {
      await response.body?.cancel();
      throw new CliError(`文件有 ${formatBytes(declared)}，超过 ${formatBytes(maxBytes)} 的读取上限。请用 --out 下载后查看`, "too_large");
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > maxBytes) {
      throw new CliError(`文件有 ${formatBytes(buffer.length)}，超过 ${formatBytes(maxBytes)} 的读取上限。请用 --out 下载后查看`, "too_large");
    }
    return buffer.toString("utf8");
  }

  /** 从 offset 开始读一段文本：拿给模型看的内容有上限。nextOffset 为 null 表示读完了 */
  async fileRange(
    fileId: string,
    offset: number,
    limit: number,
  ): Promise<{ text: string; total: number; nextOffset: number | null }> {
    const response = await this.fetchFile(fileId, { offset, length: limit });
    const contentRange = response.headers.get("content-range");
    const declared = Number(response.headers.get("content-length") ?? "0");
    const totalMatch = contentRange ? /\/(\d+)$/.exec(contentRange) : null;
    const total = totalMatch ? Number(totalMatch[1]) : declared;
    if (!response.body) return { text: "", total, nextOffset: null };
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const room = limit - received;
      if (value.byteLength > room) {
        chunks.push(value.subarray(0, room));
        received += room;
        await reader.cancel();
        break;
      }
      chunks.push(value);
      received += value.byteLength;
    }
    const body = Buffer.concat(chunks);
    const atEnd = offset + body.length >= total;
    // 没读到头时，切在一个字的中间就先不消费这个字的开头几个字节，留给下一段从 nextOffset 接着读
    const complete = atEnd ? body.length : completeUtf8Length(body);
    const nextOffset = offset + complete < total ? offset + complete : null;
    const text = new TextDecoder().decode(body.subarray(0, complete)).replace(/^\uFFFD+/, "");
    return { text, total: totalMatch ? total : Math.max(total, offset + body.length), nextOffset };
  }

  /** 取回完整的二进制内容，转成 base64 给 MCP 的图片内容块用。超过上限不读 */
  async fileBase64(fileId: string, maxBytes: number): Promise<{ data: string; total: number }> {
    const response = await this.fetchFile(fileId);
    const declared = Number(response.headers.get("content-length") ?? "0");
    if (declared > maxBytes) {
      await response.body?.cancel();
      throw new CliError(`文件有 ${formatBytes(declared)}，超过 ${formatBytes(maxBytes)} 的读取上限`, "too_large");
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > maxBytes) {
      throw new CliError(`文件有 ${formatBytes(buffer.length)}，超过 ${formatBytes(maxBytes)} 的读取上限`, "too_large");
    }
    return { data: buffer.toString("base64"), total: buffer.length };
  }

  /** 把文件写到本地磁盘 */
  async downloadFile(fileId: string, dest: string): Promise<void> {
    const response = await this.fetchFile(fileId);
    const buffer = Buffer.from(await response.arrayBuffer());
    await fsPromises.mkdir(path.dirname(dest), { recursive: true });
    await fsPromises.writeFile(dest, buffer);
  }
}

export interface LoginResult {
  server: string;
  token: string;
  user: Pick<User, "id" | "name" | "handle">;
  /** 密钥明文的开头几位，登录成功后给用户核对 */
  keyPrefix: string;
}

export interface ListQuery {
  q?: string;
  /** "none" 表示只看未归入项目的工件 */
  projectId?: string | "none";
  creatorId?: string;
  kinds?: string[];
  visibility?: Visibility;
  includeAll?: boolean;
  range?: "day" | "week" | "month" | "all";
  sort?: "updated" | "created" | "title";
  offset?: number;
  limit?: number;
}

export interface ShareOptions {
  expiresDays?: number | null;
  passphrase?: string;
  allowDownload?: boolean;
}

/** UTF-8 字节里最后一段是完整字符的长度。末尾被截断的多字节字符不算在内 */
function completeUtf8Length(bytes: Uint8Array): number {
  if (bytes.length === 0) return 0;
  let index = bytes.length - 1;
  let continuation = 0;
  while (index >= 0 && (bytes[index] & 0xc0) === 0x80 && continuation < 3) {
    index -= 1;
    continuation += 1;
  }
  if (index < 0) return 0;
  const lead = bytes[index];
  const need =
    (lead & 0x80) === 0 ? 1 : (lead & 0xe0) === 0xc0 ? 2 : (lead & 0xf0) === 0xe0 ? 3 : (lead & 0xf8) === 0xf0 ? 4 : 1;
  return bytes.length - index >= need ? bytes.length : index;
}

function sleep(seconds: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new CliError("已取消登录", "aborted", 130));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(new CliError("已取消登录", "aborted", 130));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, seconds * 1000);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
