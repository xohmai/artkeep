/* 数据请求的统一入口：查询键、分页大小和常用 hook。 */

import { QueryClient, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  ApiKeyScope,
  AppendVersionInput,
  ArtifactFile,
  AuditCategory,
  CreateArtifactInput,
  ProgressEvent,
  Role,
  SiteSettings,
  UpdateArtifactInput,
  UserStatus,
  Visibility,
} from "@/lib/types";
import { api } from "./index";
import { toListParams, type LibrarySearch } from "@/lib/library-search";
import { fetchPreviewToken, loadContent, needsLoading, type PreviewTarget, type SharedAccess } from "@/lib/content";

export type { PreviewTarget, SharedAccess } from "@/lib/content";

export const PAGE_SIZE = 24;

export const queryKeys = {
  meta: (includeAll = false) => ["meta", includeAll ? "all" : "default"] as const,
  authOptions: ["auth-options"] as const,
  library: (search: LibrarySearch) => ["artifacts", search] as const,
  artifact: (id: string) => ["artifact", id.toLowerCase()] as const,
  fileContent: (token: string, contentId: string) => ["content", token, contentId] as const,
  previewToken: (target: PreviewTarget | null) =>
    target === null
      ? (["preview-token", "none"] as const)
      : target.kind === "member"
        ? (["preview-token", "member", target.artifactId.toLowerCase(), target.versionNumber] as const)
        : (["preview-token", "shared", target.access.token, target.access.accessKey] as const),
  members: ["members"] as const,
  apiKeys: ["api-keys"] as const,
  settings: ["settings"] as const,
  storage: ["storage"] as const,
  audit: (filters: AuditFilters) => ["audit", filters] as const,
  shared: (token: string) => ["shared", token] as const,
  device: (code: string) => ["device", code] as const,
};

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: 1,
        refetchOnWindowFocus: false,
        staleTime: 15_000,
      },
    },
  });
}

export function useLibraryMeta(includeAll = false) {
  return useQuery({ queryKey: queryKeys.meta(includeAll), queryFn: () => api.getMeta(includeAll), staleTime: 60_000 });
}

export function useLibrary(search: LibrarySearch) {
  const params = toListParams(search);
  return useInfiniteQuery({
    queryKey: queryKeys.library(search),
    queryFn: ({ pageParam }) => api.listArtifacts({ ...params, offset: pageParam, limit: PAGE_SIZE }),
    initialPageParam: 0,
    getNextPageParam: (last, all) => {
      const loaded = all.reduce((sum, page) => sum + page.items.length, 0);
      return loaded < last.total ? loaded : undefined;
    },
  });
}

export function useArtifact(id: string) {
  return useQuery({
    queryKey: queryKeys.artifact(id),
    queryFn: () => api.getArtifact(id),
    enabled: Boolean(id),
    retry: false,
    staleTime: 10_000,
  });
}

/** 取一个文件的内容。图片、音视频、PDF 和 HTML 不用取，预览器直接用地址 */
export function useFileContent(file: ArtifactFile | null | undefined, access?: SharedAccess) {
  return useQuery({
    queryKey: queryKeys.fileContent(access?.token ?? "", file?.contentId ?? ""),
    queryFn: ({ signal }) => loadContent(file!, access, signal),
    enabled: Boolean(file?.contentId) && needsLoading(file?.kind ?? "other"),
    staleTime: Infinity,
    // Word 文件是整个放在缓存里的，看一会儿就放掉
    gcTime: 10 * 60_000,
    retry: false,
  });
}

/** 取 HTML 沙箱预览的短时签名凭证（按版本缓存） */
export function usePreviewToken(target: PreviewTarget | null, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.previewToken(target),
    queryFn: ({ signal }) => fetchPreviewToken(target!, signal),
    enabled: enabled && target !== null,
    staleTime: 6 * 60 * 60_000,
    retry: false,
  });
}

/** 工件相关的查询在增删改之后统一失效 */
function useInvalidateArtifact() {
  const queryClient = useQueryClient();
  return (id?: string) => {
    void queryClient.invalidateQueries({ queryKey: ["artifacts"] });
    void queryClient.invalidateQueries({ queryKey: ["meta"] });
    // 这些操作会写进操作记录，也会改变存储用量
    void queryClient.invalidateQueries({ queryKey: ["audit"] });
    void queryClient.invalidateQueries({ queryKey: ["storage"] });
    if (id) void queryClient.invalidateQueries({ queryKey: queryKeys.artifact(id) });
  };
}

export interface UploadVars {
  input: CreateArtifactInput;
  onProgress?: (event: ProgressEvent) => void;
  signal?: AbortSignal;
}

export interface AppendVars extends Omit<UploadVars, "input"> {
  artifactId: string;
  input: AppendVersionInput;
}

export function useCreateArtifact() {
  const invalidate = useInvalidateArtifact();
  return useMutation({
    mutationFn: (vars: UploadVars) => api.createArtifact(vars.input, vars.onProgress, vars.signal),
    onSuccess: () => invalidate(),
  });
}

export function useAppendVersion() {
  const invalidate = useInvalidateArtifact();
  return useMutation({
    mutationFn: (vars: AppendVars) => api.appendVersion(vars.artifactId, vars.input, vars.onProgress, vars.signal),
    onSuccess: (data) => invalidate(data.id),
  });
}

export function useUpdateArtifact(artifactId: string) {
  const invalidate = useInvalidateArtifact();
  return useMutation({
    mutationFn: (patch: UpdateArtifactInput) => api.updateArtifact(artifactId, patch),
    onSuccess: () => invalidate(artifactId),
  });
}

export function useUpdateVisibility(artifactId: string) {
  const invalidate = useInvalidateArtifact();
  return useMutation({
    mutationFn: (visibility: Visibility) => api.updateArtifact(artifactId, { visibility }),
    onSuccess: () => invalidate(artifactId),
  });
}

export function useDeleteArtifact() {
  const invalidate = useInvalidateArtifact();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteArtifact(id),
    // 删掉的那份缓存直接清掉，否则按返回键还会看到它
    onSuccess: (_result, id) => {
      queryClient.removeQueries({ queryKey: queryKeys.artifact(id) });
      invalidate(id);
    },
  });
}

export function useAddComment(artifactId: string) {
  const invalidate = useInvalidateArtifact();
  return useMutation({
    mutationFn: (input: { versionNumber: number; body: string }) => api.addComment(artifactId, input),
    onSuccess: () => invalidate(artifactId),
  });
}

export function useDeleteComment(artifactId: string) {
  const invalidate = useInvalidateArtifact();
  return useMutation({
    mutationFn: (commentId: string) => api.deleteComment(artifactId, commentId),
    onSuccess: () => invalidate(artifactId),
  });
}

export function useCreateShare(artifactId: string) {
  const invalidate = useInvalidateArtifact();
  return useMutation({
    mutationFn: (input: { expiresDays: number | null; passphrase: string | null; allowDownload: boolean }) =>
      api.createShare(artifactId, input),
    onSuccess: () => invalidate(artifactId),
  });
}

export function useRevokeShare(artifactId: string) {
  const invalidate = useInvalidateArtifact();
  return useMutation({
    mutationFn: (shareId: string) => api.revokeShare(artifactId, shareId),
    onSuccess: () => invalidate(artifactId),
  });
}

/** 登录页要知道开没开公开注册；管理员可能随时改，所以每次进页面都重新问 */
export function useAuthOptions() {
  return useQuery({ queryKey: queryKeys.authOptions, queryFn: () => api.getAuthOptions(), staleTime: 0 });
}

export function useLogin() {
  return useMutation({ mutationFn: (input: { handle: string; password: string }) => api.login(input) });
}

export function useSignUp() {
  return useMutation({ mutationFn: (input: { name: string; handle: string; password: string }) => api.signUp(input) });
}

/* ---------- 管理后台 ---------- */

export function useMembers() {
  return useQuery({ queryKey: queryKeys.members, queryFn: () => api.listMembers() });
}

export function useCreateMember() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; handle: string; password: string; role: Role }) => api.createMember(input),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: queryKeys.members }),
  });
}

export function useUpdateMember() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: { id: string; patch: { role?: Role; status?: UserStatus } }) => api.updateMember(vars.id, vars.patch),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: queryKeys.members }),
  });
}

export function useApiKeys() {
  return useQuery({ queryKey: queryKeys.apiKeys, queryFn: () => api.listApiKeys() });
}

export interface CreateApiKeyInput {
  name: string;
  ownerId: string;
  scopes: ApiKeyScope[];
  expiresDays: number | null;
}

export function useCreateApiKey() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateApiKeyInput) => api.createApiKey(input),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: queryKeys.apiKeys }),
  });
}

export function useRevokeApiKey() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.revokeApiKey(id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: queryKeys.apiKeys }),
  });
}

export function useSettings() {
  return useQuery({ queryKey: queryKeys.settings, queryFn: () => api.getSettings() });
}

export function useUpdateSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<SiteSettings>) => api.updateSettings(patch),
    onSuccess: (settings) => {
      queryClient.setQueryData(queryKeys.settings, settings);
      // 上传限制和默认可见范围跟着设置走
      void queryClient.invalidateQueries({ queryKey: ["meta"] });
    },
  });
}

export function useStorageUsage() {
  return useQuery({ queryKey: queryKeys.storage, queryFn: () => api.getStorageUsage() });
}

export interface AuditFilters {
  category?: AuditCategory;
  userId?: string;
  q?: string;
}

export const AUDIT_PAGE_SIZE = 40;

export function useAudit(filters: AuditFilters) {
  return useInfiniteQuery({
    queryKey: queryKeys.audit(filters),
    queryFn: ({ pageParam }) => api.listAudit({ ...filters, offset: pageParam, limit: AUDIT_PAGE_SIZE }),
    initialPageParam: 0,
    getNextPageParam: (last, all) => {
      const loaded = all.reduce((sum, page) => sum + page.items.length, 0);
      return loaded < last.total ? loaded : undefined;
    },
  });
}

/* ---------- 公开分享页 ---------- */

/** 打开分享链接时带的东西：这次输入的口令，或者之前打开时拿到的取内容凭证 */
export interface ShareCredential {
  passphrase: string | null;
  accessKey: string | null;
}

export function useShared(token: string, credential: ShareCredential, attempt = 0) {
  return useQuery({
    // 每提交一次口令都是一次新的请求，不沿用上一次（可能口令不对）的结果。口令不放进键里
    queryKey: [...queryKeys.shared(token), attempt],
    // 口令对不上时弹回口令框，不自动重试
    queryFn: () => api.openShare(token, credential.passphrase, credential.accessKey),
    retry: false,
    staleTime: Infinity,
    gcTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

/* ---------- CLI 登录的授权页 ---------- */

/** 这个登录请求是谁发起的、处理过没有。同意或拒绝之后它就被 CLI 取走，所以之后不再重新取 */
export function useDevice(code: string) {
  return useQuery({
    queryKey: queryKeys.device(code),
    queryFn: () => api.getDevice(code),
    enabled: code.length > 0,
    retry: false,
    staleTime: Infinity,
    gcTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

export function useDecideDevice(code: string) {
  return useMutation({ mutationFn: (approve: boolean) => api.decideDevice(code, approve) });
}
