/* 前端唯一的数据出入口。实现在 http.ts，数据都来自服务端接口。 */

import type {
  ApiKey,
  ApiKeyScope,
  Artifact,
  ArtifactDetail,
  AppendVersionInput,
  AuditParams,
  AuditResult,
  Comment,
  CreateArtifactInput,
  DeviceInfo,
  LibraryMeta,
  ListParams,
  ListResult,
  MemberWithStats,
  ProgressEvent,
  Role,
  SharedArtifact,
  ShareLink,
  SiteSettings,
  StorageUsage,
  UpdateArtifactInput,
  User,
  UserStatus,
  Visibility,
} from "@/lib/types";

// 接口出错时服务端给的状态码、错误码和提示，和网页用的是同一个类
export { ApiError } from "@artkeep/contract";

export interface AuthOptions {
  publicSignup: boolean;
  /** 站点里还没有账号：第一个注册的会成为管理员 */
  needsSetup: boolean;
}

export interface ApiClient {
  /* ---------- 账号 ---------- */

  /** 登录页要知道的信息，不用登录 */
  getAuthOptions(): Promise<AuthOptions>;
  login(input: { handle: string; password: string }): Promise<User>;
  signUp(input: { name: string; handle: string; password: string }): Promise<User>;
  logout(): Promise<void>;

  /* ---------- 工件 ---------- */

  getMeta(includeAll?: boolean): Promise<LibraryMeta>;
  listArtifacts(params: ListParams): Promise<ListResult>;
  getArtifact(id: string): Promise<ArtifactDetail>;
  /** 文件按 multipart 上传，进度按已发出的字节估算 */
  createArtifact(input: CreateArtifactInput, onProgress?: (event: ProgressEvent) => void, signal?: AbortSignal): Promise<Artifact>;
  appendVersion(
    artifactId: string,
    input: AppendVersionInput,
    onProgress?: (event: ProgressEvent) => void,
    signal?: AbortSignal,
  ): Promise<Artifact>;
  updateArtifact(artifactId: string, patch: UpdateArtifactInput): Promise<Artifact>;
  updateArtifactVisibility(artifactId: string, visibility: Visibility): Promise<Artifact>;
  deleteArtifact(artifactId: string): Promise<void>;
  addComment(artifactId: string, input: { versionNumber: number; body: string }): Promise<Comment>;
  deleteComment(artifactId: string, commentId: string): Promise<void>;
  createShare(
    artifactId: string,
    input: { expiresDays: number | null; passphrase: string | null; allowDownload: boolean },
  ): Promise<ShareLink>;
  revokeShare(artifactId: string, shareId: string): Promise<ShareLink>;

  /* ---------- 公开分享页：不登录 ---------- */

  /** 打开一条分享链接。要口令的带上口令，或者带上之前拿到的取内容凭证；返回里有一个新的凭证 */
  openShare(token: string, passphrase?: string | null, accessKey?: string | null): Promise<SharedArtifact>;

  /* ---------- CLI 登录的授权页 ---------- */

  getDevice(code: string): Promise<DeviceInfo>;
  decideDevice(code: string, approve: boolean): Promise<void>;

  /* ---------- 管理后台：只有管理员能调 ---------- */

  listMembers(): Promise<MemberWithStats[]>;
  createMember(input: { name: string; handle: string; password: string; role: Role }): Promise<User>;
  updateMember(id: string, patch: { role?: Role; status?: UserStatus }): Promise<User>;
  listApiKeys(): Promise<ApiKey[]>;
  /** 密钥明文只在这一次返回里出现 */
  createApiKey(input: { name: string; ownerId: string; scopes: ApiKeyScope[]; expiresDays: number | null }): Promise<{ key: ApiKey; secret: string }>;
  revokeApiKey(id: string): Promise<ApiKey>;
  getSettings(): Promise<SiteSettings>;
  updateSettings(patch: Partial<SiteSettings>): Promise<SiteSettings>;
  getStorageUsage(): Promise<StorageUsage>;
  listAudit(params: AuditParams): Promise<AuditResult>;
}
