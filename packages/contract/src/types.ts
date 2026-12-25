/* 领域模型。网页、服务端、CLI 和 MCP 共用这一份，接口返回的结构和这里一一对应。 */

export type Role = "admin" | "member";
export type UserStatus = "active" | "disabled";

export interface User {
  id: string;
  name: string;
  /** 登录名，也是 CLI 里显示的名字 */
  handle: string;
  role: Role;
  /** 停用后立即无法登录，已发布的内容保留 */
  status: UserStatus;
  createdAt: number;
  lastSeenAt: number | null;
}

/** 成员页上多带两个计数 */
export interface MemberWithStats extends User {
  artifactCount: number;
  activeKeyCount: number;
}

/** 文件的大类别，决定用哪种方式预览。 */
export type FileKind =
  | "markdown"
  | "pdf"
  | "image"
  | "html"
  | "csv"
  | "json"
  | "text"
  | "code"
  | "docx"
  | "xlsx"
  | "pptx"
  | "audio"
  | "video"
  | "other";

/** 工件可见范围：仅自己可见，或在团队中对所有成员开放 */
export type Visibility = "private" | "team";

/** 发布入口：CLI、MCP 还是网页。 */
export type PublishSource = "cli" | "mcp" | "web";

export interface ArtifactFile {
  id: string;
  /** 版本内的相对路径，目录发布时保留层级 */
  path: string;
  /** 字节数 */
  size: number;
  kind: FileKind;
  contentType: string;
  /** 取文件内容时使用的标识，跨版本可能不同。没有可取的内容时为 null */
  contentId: string | null;
  /** 版本对比使用的 SHA-256 摘要。旧服务端、公开分享和模拟数据可省略 */
  sha256?: string;
}

export interface ArtifactVersion {
  id: string;
  /** 从 1 开始递增 */
  number: number;
  /** 发布说明 */
  message: string;
  createdAt: number;
  authorId: string;
  source: PublishSource;
  /** 默认打开的文件 */
  mainPath: string;
  files: ArtifactFile[];
}

export interface Artifact {
  /** 短 ID，出现在链接和 CLI 里，例如 k3f9x2 */
  id: string;
  title: string;
  description: string;
  tags: string[];
  projectId: string | null;
  visibility: Visibility;
  createdById: string;
  createdAt: number;
  updatedAt: number;
  /** 按版本号升序 */
  versions: ArtifactVersion[];
}

export interface UpdateArtifactInput {
  title?: string;
  description?: string;
  tags?: string[];
  /** 项目名；传空字符串或 null 表示移出项目 */
  projectName?: string | null;
  visibility?: Visibility;
}

export interface Comment {
  id: string;
  artifactId: string;
  /** 针对哪个版本 */
  versionNumber: number;
  authorId: string;
  /** 是否由 agent 通过 MCP 的 comment_create 写入 */
  byAgent: boolean;
  body: string;
  createdAt: number;
}

export interface ShareLink {
  id: string;
  artifactId: string;
  createdById: string;
  createdAt: number;
  /** null 表示永久有效 */
  expiresAt: number | null;
  /** 是否设了口令。服务端只存口令的哈希，创建之后谁也读不回明文 */
  hasPassphrase: boolean;
  /** 撤回时间，null 表示没有撤回 */
  revokedAt: number | null;
  visitCount: number;
  lastVisitedAt: number | null;
  /** 出现在分享链接里的随机串 */
  token: string;
  /** 拿到链接的人能不能下载原件 */
  allowDownload: boolean;
}

export type ShareStatus = "active" | "expired" | "revoked";

export interface Limits {
  /** 单个文件的上限（字节） */
  maxFileSize: number;
  /** 单个版本的总上限（字节） */
  maxVersionSize: number;
  /** 单个版本最多多少个文件 */
  maxFilesPerVersion: number;
}

/* ---------- 列表页用的汇总 ---------- */

export interface ArtifactSummary {
  id: string;
  title: string;
  description: string;
  tags: string[];
  projectId: string | null;
  projectName: string | null;
  visibility: Visibility;
  createdById: string;
  creatorName: string;
  createdAt: number;
  updatedAt: number;
  latestVersion: number;
  versionCount: number;
  fileCount: number;
  size: number;
  mainKind: FileKind;
  mainPath: string;
  commentCount: number;
  activeShareCount: number;
  /** 主文件开头几行，文本类文件才有，用在列表缩略图上 */
  snippet: string | null;
  /** 主文件的内容标识，图片缩略图用 */
  mainContentId: string | null;
}

export interface ArtifactDetail {
  artifact: Artifact;
  projectName: string | null;
  comments: Comment[];
  shares: ShareLink[];
  /** 这个工件里出现过的所有成员（创建者、版本作者、评论作者） */
  authors: Record<string, User>;
}

export type TimeRange = "day" | "week" | "month" | "all";
export type SortField = "updated" | "created" | "title";

export interface ListParams {
  q?: string;
  /** "none" 表示只看未归入项目的工件 */
  projectId?: string | "none";
  creatorId?: string;
  kinds?: FileKind[];
  visibility?: Visibility;
  /** 仅管理员有效：是否包含其他成员的私密工件 */
  includeAll?: boolean;
  range?: TimeRange;
  sort?: SortField;
  offset?: number;
  limit?: number;
}

export interface Facets {
  projects: { id: string | null; name: string; count: number }[];
  creators: { id: string; name: string; count: number }[];
  kinds: { kind: FileKind; count: number }[];
}

export interface ListResult {
  items: ArtifactSummary[];
  total: number;
  facets: Facets;
}

export interface LibraryStats {
  artifacts: number;
  versions: number;
  projects: number;
  /** 所有最新版本的文件总大小 */
  bytes: number;
}

export interface LibraryMeta {
  limits: Limits;
  defaultVisibility: Visibility;
  stats: LibraryStats;
  users: User[];
  projects: { id: string; name: string }[];
  /** 已用过的标签及出现次数，按次数降序 */
  tags: { name: string; count: number }[];
}

/* ---------- 管理后台 ---------- */

/** API 密钥能做的事：发布（含追加版本）、读取、以 agent 身份写评论 */
export type ApiKeyScope = "publish" | "read" | "comment";

export interface ApiKey {
  id: string;
  /** 用途说明，比如「周报机器人」 */
  name: string;
  ownerId: string;
  scopes: ApiKeyScope[];
  createdAt: number;
  /** null 表示长期有效 */
  expiresAt: number | null;
  lastUsedAt: number | null;
  /** 吊销时间，null 表示没有吊销 */
  revokedAt: number | null;
  /** 密钥明文的开头几位，列表里用来辨认 */
  prefix: string;
}

export interface SiteSettings {
  /** 开启后登录页出现自助注册 */
  publicSignup: boolean;
  /** 新建工件时的默认可见范围 */
  defaultVisibility: Visibility;
  limits: Limits;
}

export interface StorageUsage {
  /** 所有版本的所有文件加起来 */
  usedBytes: number;
  quotaBytes: number;
  versions: number;
  files: number;
  byProject: { id: string | null; name: string; bytes: number }[];
  byKind: { kind: FileKind; bytes: number }[];
}

export type AuditAction =
  | "publish"
  | "append"
  | "update"
  | "delete"
  | "share"
  | "unshare"
  | "visibility"
  | "login"
  | "member"
  | "key"
  | "settings";

/** 记录页上的筛选项：追加版本和编辑信息归到发布，撤回和可见范围变更归到分享 */
export type AuditCategory = Exclude<AuditAction, "append" | "update" | "unshare" | "visibility">;

export interface AuditEntry {
  id: string;
  at: number;
  /** 系统动作时为 null */
  userId: string | null;
  action: AuditAction;
  /** 工件还在时才有，点进去能打开它 */
  artifactId?: string;
  title: string;
  detail: string;
}

export interface AuditParams {
  category?: AuditCategory;
  userId?: string;
  /** 搜工件标题和成员名 */
  q?: string;
  offset?: number;
  limit?: number;
}

export interface AuditResult {
  items: AuditEntry[];
  total: number;
  /** 各类操作的条数，不受筛选影响 */
  counts: Record<AuditCategory, number>;
}

/* ---------- 公开分享页（不登录） ---------- */

export interface SharedArtifact {
  /** 始终是最新版本 */
  artifact: Artifact;
  creatorName: string;
  allowDownload: boolean;
  /** null 表示长期有效 */
  expiresAt: number | null;
  /** 取文件内容时带上它，不用每次都传口令。有效期最长 12 小时，撤回或过期后立刻失效 */
  accessKey: string;
}

/* ---------- CLI 登录（设备码） ---------- */

/** 设备码登录的状态：等用户确认、已同意、已拒绝、已过期 */
export type DeviceStatus = "pending" | "approved" | "denied" | "expired";

/** `artkeep login` 发起登录后拿到的东西 */
export interface DeviceAuthorization {
  /** CLI 轮询结果用的码，不给人看 */
  deviceCode: string;
  /** 给人核对用的码，形如 WDJB-MJHT */
  userCode: string;
  /** 让用户打开的网页 */
  verificationUrl: string;
  /** 多少秒后失效 */
  expiresIn: number;
  /** 隔多少秒轮询一次 */
  interval: number;
}

/** 授权页上看到的信息，要登录后才能取 */
export interface DeviceInfo {
  userCode: string;
  /** 发起登录的一端自报的名字，比如「Artkeep CLI」 */
  clientName: string;
  createdAt: number;
  expiresAt: number;
  status: DeviceStatus;
}

/** CLI 轮询的结果。同意时一并给出新创建的密钥，明文只出现这一次 */
export interface DevicePollResult {
  status: DeviceStatus;
  key?: ApiKey;
  secret?: string;
}
