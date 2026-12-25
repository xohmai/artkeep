/* 服务端接口的 HTTP 实现。网页和服务端同源，登录态靠 Cookie，所以不用自己带令牌。
   读接口发 GET；写接口一律发 JSON —— 服务端只认 JSON，这也是它防跨站冒用登录态的一环。 */

import { ApiError } from "@artkeep/contract";
import { toast } from "sonner";
import type { ApiClient } from "./client";
import { setSession } from "@/lib/session";
import type { AppendVersionInput, Artifact, CreateArtifactInput, ListParams, ProgressEvent, UploadFileInput, User } from "@/lib/types";
import { basename } from "@/lib/utils";

const BASE = "/api";

/** 接口出错时响应体里给出的结构 */
interface ErrorBody {
  error: { code?: string; message?: string };
}

function toError(status: number, body: unknown): ApiError {
  const error = (body as Partial<ErrorBody> | null)?.error;
  return new ApiError(status, error?.message || `请求没有成功（HTTP ${status}）`, error?.code || "error");
}

function offline(): ApiError {
  return new ApiError(0, "连不上服务端。请确认 Artkeep 正在运行，或者网络是通的", "offline");
}

const isAbort = (cause: unknown): boolean => cause instanceof DOMException && cause.name === "AbortError";

/** 带着登录态却被拒：会话已经没了（过期，或者被管理员停用）。清掉本地的登录状态，页面会回到登录页 */
function unauthorized(path: string): void {
  // 不用登录的接口（登录本身、公开分享）返回 401 是正常情况：密码不对、口令不对，和登录状态无关
  if (path.startsWith("/auth/") || path.startsWith("/shared/")) return;
  toast("登录状态已失效，请重新登录");
  setSession(null);
}

async function parse<T>(response: Response, path: string): Promise<T> {
  if (response.status === 401) unauthorized(path);
  if (!response.ok) {
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      // 没有可读的 JSON 就用默认提示
    }
    throw toError(response.status, body);
  }
  return (await response.json()) as T;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  if (init.body !== undefined) headers.set("Content-Type", "application/json");
  let response: Response;
  try {
    response = await fetch(`${BASE}${path}`, { ...init, headers });
  } catch (cause) {
    // 调用方主动取消的照原样抛出，让它认得出来
    if (isAbort(cause)) throw cause;
    throw offline();
  }
  return parse<T>(response, path);
}

const get = <T>(path: string, signal?: AbortSignal) => request<T>(path, { signal });

const send = <T>(path: string, method: "POST" | "PATCH", body: unknown = {}) =>
  request<T>(path, { method, body: JSON.stringify(body) });

const del = <T>(path: string) => request<T>(path, { method: "DELETE" });

/** 查询参数：值为 undefined 的不带上 */
function query(params: Record<string, string | number | boolean | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

const segment = encodeURIComponent;

/** 发布：meta 字段排在最前面，之后每个文件各占一段，段名就是它在版本里的路径。上传进度按已发出的字节估算 */
function publish(
  path: string,
  meta: Record<string, unknown>,
  files: UploadFileInput[],
  onProgress?: (event: ProgressEvent) => void,
  signal?: AbortSignal,
): Promise<Artifact> {
  return new Promise((resolve, reject) => {
    const abortError = () => new DOMException("上传已取消", "AbortError");
    if (signal?.aborted) {
      reject(abortError());
      return;
    }

    // 每个文件从第几个字节开始，用来把整体进度折算到当前文件
    const offsets: number[] = [];
    let total = 0;
    for (const item of files) {
      offsets.push(total);
      total += item.file.size;
    }
    const report = (phase: ProgressEvent["phase"], loaded: number) => {
      if (!onProgress) return;
      let index = 0;
      for (let i = 0; i < files.length; i += 1) {
        if (offsets[i] <= loaded) index = i;
      }
      const size = files[index].file.size;
      onProgress({
        index,
        fileProgress: size === 0 ? 1 : Math.min(1, (loaded - offsets[index]) / size),
        totalProgress: total === 0 ? 1 : Math.min(1, loaded / total),
        phase,
      });
    };

    const form = new FormData();
    form.append("meta", JSON.stringify(meta));
    for (const item of files) form.append(item.path, item.file, basename(item.path));

    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${BASE}${path}`);
    xhr.setRequestHeader("Accept", "application/json");
    xhr.responseType = "json";
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) report("uploading", event.loaded);
    };
    // 字节发完了，服务端还在校验和入库
    xhr.upload.onload = () => report("processing", total);
    xhr.onload = () => {
      const body: unknown = xhr.response;
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(body as Artifact);
        return;
      }
      if (xhr.status === 401) unauthorized(path);
      reject(toError(xhr.status, body));
    };
    xhr.onerror = () => reject(offline());
    xhr.onabort = () => reject(abortError());
    signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(form);
  });
}

export const httpApi: ApiClient = {
  /* ---------- 账号 ---------- */

  getAuthOptions: () => get("/auth/options"),
  login: async (input) => {
    const { user } = await send<{ user: User }>("/auth/login", "POST", input);
    setSession(user);
    return user;
  },
  signUp: async (input) => {
    const { user } = await send<{ user: User }>("/auth/signup", "POST", input);
    setSession(user);
    return user;
  },
  logout: async () => {
    await send("/auth/logout", "POST");
  },

  /* ---------- 工件 ---------- */

  getMeta: (includeAll) => get(`/meta${query({ includeAll: includeAll ? 1 : undefined })}`),

  listArtifacts: (params: ListParams) =>
    get(
      `/artifacts${query({
        q: params.q?.trim() || undefined,
        projectId: params.projectId,
        creatorId: params.creatorId,
        kinds: params.kinds?.length ? params.kinds.join(",") : undefined,
        visibility: params.visibility,
        includeAll: params.includeAll ? 1 : undefined,
        range: params.range,
        sort: params.sort,
        offset: params.offset,
        limit: params.limit,
      })}`,
    ),

  getArtifact: (id) => get(`/artifacts/${segment(id)}`),

  createArtifact: (input: CreateArtifactInput, onProgress, signal) =>
    publish(
      "/artifacts",
      {
        title: input.title,
        description: input.description,
        tags: input.tags,
        projectName: input.projectName,
        visibility: input.visibility,
        mainPath: input.mainPath,
      },
      input.files,
      onProgress,
      signal,
    ),

  appendVersion: (artifactId, input: AppendVersionInput, onProgress, signal) =>
    publish(
      `/artifacts/${segment(artifactId)}/versions`,
      { message: input.message, mainPath: input.mainPath, baseline: input.baseline },
      input.files,
      onProgress,
      signal,
    ),

  updateArtifact: (artifactId, patch) => send(`/artifacts/${segment(artifactId)}`, "PATCH", patch),
  updateArtifactVisibility: (artifactId, visibility) => send(`/artifacts/${segment(artifactId)}`, "PATCH", { visibility }),

  deleteArtifact: async (artifactId) => {
    await del(`/artifacts/${segment(artifactId)}`);
  },
  addComment: (artifactId, input) => send(`/artifacts/${segment(artifactId)}/comments`, "POST", input),
  deleteComment: async (artifactId, commentId) => {
    await del(`/artifacts/${segment(artifactId)}/comments/${segment(commentId)}`);
  },
  createShare: (artifactId, input) => send(`/artifacts/${segment(artifactId)}/shares`, "POST", input),
  revokeShare: (artifactId, shareId) => del(`/artifacts/${segment(artifactId)}/shares/${segment(shareId)}`),

  /* ---------- 公开分享页 ---------- */

  openShare: (token, passphrase = null, accessKey = null) =>
    send(`/shared/${segment(token)}/access`, "POST", { passphrase: passphrase?.trim() || null, accessKey: accessKey || null }),

  /* ---------- CLI 登录的授权页 ---------- */

  getDevice: (code) => get(`/auth/device/${segment(code.trim())}`),
  decideDevice: async (code, approve) => {
    await send(`/auth/device/${segment(code.trim())}/${approve ? "approve" : "deny"}`, "POST");
  },

  /* ---------- 管理后台 ---------- */

  listMembers: () => get("/admin/members"),
  createMember: (input) => send("/admin/members", "POST", input),
  updateMember: (id, patch) => send(`/admin/members/${segment(id)}`, "PATCH", patch),
  listApiKeys: () => get("/admin/api-keys"),
  createApiKey: (input) => send("/admin/api-keys", "POST", input),
  revokeApiKey: (id) => del(`/admin/api-keys/${segment(id)}`),
  getSettings: () => get("/admin/settings"),
  updateSettings: (patch) => send("/admin/settings", "PATCH", patch),
  getStorageUsage: () => get("/admin/storage"),
  listAudit: (params) =>
    get(
      `/admin/audit${query({
        category: params.category,
        userId: params.userId,
        q: params.q?.trim() || undefined,
        offset: params.offset,
        limit: params.limit,
      })}`,
    ),
};
