/* CLI 和 MCP 都要用到的查找逻辑：选出要看版本、按路径找文件、把项目名换成 ID。 */

import { ARTIFACT_ID_LENGTH, ID_ALPHABET, isTextLike } from "@artkeep/contract";
import type { ArtifactDetail, ArtifactFile, ArtifactSummary, ArtifactVersion, ListResult } from "@artkeep/contract/types";
import { CliError } from "./errors.ts";
import type { ArtkeepClient, ListQuery } from "./api.ts";

const ID_RE = new RegExp(`^[${ID_ALPHABET}]{${ARTIFACT_ID_LENGTH}}$`);

/** 看着像一个工件 ID：6 位，用的是短 ID 的字符表 */
export function looksLikeArtifactId(value: string): boolean {
  return ID_RE.test(value.trim());
}

/** 工件在网页上的地址 */
export function artifactUrl(server: string, id: string, view: { version?: number; path?: string } = {}): string {
  const params = new URLSearchParams();
  if (view.version !== undefined) params.set("v", String(view.version));
  if (view.path) params.set("f", view.path);
  const query = params.toString();
  return `${server}/a/${encodeURIComponent(id)}${query ? `?${query}` : ""}`;
}

export function shareUrl(server: string, token: string): string {
  return `${server}/s/${encodeURIComponent(token)}`;
}

/** 要看的版本：不指定就是最新的 */
export function pickVersion(detail: ArtifactDetail, number?: number): ArtifactVersion {
  const versions = detail.artifact.versions;
  const latest = versions[versions.length - 1];
  if (number === undefined) return latest;
  const found = versions.find((version) => version.number === number);
  if (!found) {
    throw new CliError(`「${detail.artifact.title}」没有 v${number}，现在的版本是 v1 到 v${latest.number}`, "bad_version");
  }
  return found;
}

const normalize = (value: string) => value.trim().replace(/\\/g, "/").replace(/^\.\//, "");

/** 按路径找文件。先找完全一样的（区分大小写，再不区分），找不到再看是不是只有一个文件以它结尾 */
export function locateFile(version: ArtifactVersion, requested: string): ArtifactFile {
  const wanted = normalize(requested);
  const segments = wanted.split("/").filter(Boolean);
  if (segments.length === 0 || wanted.includes("\\") || segments.includes("..")) {
    throw new CliError(`文件路径不合法：${requested}`, "bad_path");
  }
  const lower = wanted.toLowerCase();
  const found = version.files.find((file) => file.path === wanted) ?? version.files.find((file) => file.path.toLowerCase() === lower);
  if (found) return found;
  const tail = version.files.filter((file) => file.path.toLowerCase().endsWith(`/${lower}`));
  if (tail.length === 1) return tail[0];
  if (tail.length > 1) {
    throw new CliError(`有几个文件都对得上「${requested}」，请写完整路径：\n${tail.map((file) => `  ${file.path}`).join("\n")}`, "ambiguous_path");
  }
  const listing = version.files.slice(0, 30).map((file) => `  ${file.path}`);
  const more = version.files.length > 30 ? `\n  ……一共 ${version.files.length} 个文件` : "";
  throw new CliError(`v${version.number} 里没有「${requested}」。这个版本的文件有：\n${listing.join("\n")}${more}`, "file_not_found");
}

/** 文件内容的标识，取内容时用它。服务端总会给；真没有就说明数据不对 */
export function contentOf(file: ArtifactFile): string {
  if (!file.contentId) throw new CliError(`「${file.path}」没有可以取回的内容`, "no_content");
  return file.contentId;
}

/** 能不能当成文字读出来。二进制的文件只能下载 */
export function isPrintable(file: Pick<ArtifactFile, "kind" | "contentType">): boolean {
  // SVG 是图片，但内容本来就是文本，读出来没有副作用
  return isTextLike(file.kind) || file.contentType.startsWith("text/") || file.contentType === "image/svg+xml";
}

/** 项目名换成 ID。写的已经是 ID 就原样返回 */
export async function resolveProjectId(client: ArtkeepClient, project: string): Promise<string> {
  const key = project.trim().toLowerCase();
  const { projects } = await client.meta();
  const found = projects.find((item) => item.id.toLowerCase() === key) ?? projects.find((item) => item.name.toLowerCase() === key);
  if (!found) {
    const names = projects.map((item) => item.name).join("、") || "（还没有项目）";
    throw new CliError(`找不到项目「${project}」。现有的项目：${names}`, "project_not_found");
  }
  return found.id;
}

/** 服务端的关键词也会匹配到标签，所以先请它缩小范围，再在这里逐个核对，按标签精确筛选 */
export async function listArtifacts(client: ArtkeepClient, query: ListQuery, tags: string[] = []): Promise<ListResult> {
  const wanted = tags.map((tag) => tag.trim().replace(/^#/, "").toLowerCase()).filter(Boolean);
  if (wanted.length === 0) return client.list(query);

  // 没有关键词时拿第一个标签当关键词
  const narrowed: ListQuery = { ...query, q: query.q ?? wanted[0], limit: 100 };
  const matched: ArtifactSummary[] = [];
  let offset = 0;
  let page: ListResult;
  do {
    page = await client.list({ ...narrowed, offset });
    matched.push(...page.items.filter((item) => wanted.every((tag) => item.tags.some((own) => own.toLowerCase() === tag))));
    offset += page.items.length;
  } while (offset < page.total && offset < 1000);
  // 筛完之后再分页，这样总数是准的
  const start = query.offset ?? 0;
  return { ...page, items: matched.slice(start, start + (query.limit ?? 30)), total: matched.length };
}

const normalizeTag = (raw: string): string => raw.trim().replace(/^#/, "").slice(0, 20);

/** 在现有标签上增删标签：先按小写移除 removeTags，再依次追加 addTags（自动去重、去 #） */
export function mergeTags(current: string[], addTags: string[] = [], removeTags: string[] = []): string[] {
  const removals = new Set(removeTags.map((tag) => normalizeTag(tag).toLowerCase()).filter(Boolean));
  const next: string[] = [];
  for (const existing of current) {
    const clean = normalizeTag(existing);
    if (!clean) continue;
    if (removals.has(clean.toLowerCase())) continue;
    if (!next.some((item) => item.toLowerCase() === clean.toLowerCase())) next.push(clean);
  }
  for (const incoming of addTags) {
    const clean = normalizeTag(incoming);
    if (!clean) continue;
    if (!next.some((item) => item.toLowerCase() === clean.toLowerCase())) next.push(clean);
  }
  if (next.length > 8) throw new CliError("标签最多 8 个", "bad_tags");
  return next;
}
