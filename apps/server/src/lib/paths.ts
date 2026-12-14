/* 文件路径的清洗。发布上来的路径是客户端给的，落到磁盘之前必须先过这里。 */

import { ApiError } from "@artkeep/contract";

const MAX_LENGTH = 1024;
const MAX_SEGMENT_BYTES = 255;
/** 控制字符，加上 Windows 不允许出现在文件名里的字符。服务端可能跑在 Windows 上，数据卷也可能挂在 Windows 上 */
const FORBIDDEN = /[\u0000-\u001f\u007f<>:"|?*]/;
/** Windows 的保留设备名，连带着扩展名一起算 */
const RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;

const bad = (message: string) => new ApiError(400, message, "bad_path");

/** 把客户端给的路径变成干净的相对路径：斜杠和反斜杠都当分隔符，去掉空段和当前目录段，去掉首尾空白。
    有 `..`、非法字符或保留名时拒绝，不做猜测性的修补。 */
export function cleanRelativePath(raw: string): string {
  if (typeof raw !== "string" || raw.length === 0) throw bad("文件路径不能为空");
  if (raw.length > MAX_LENGTH) throw bad(`文件路径「${raw.slice(0, 60)}…」太长，最多 ${MAX_LENGTH} 个字符`);
  const parts: string[] = [];
  for (const piece of raw.split(/[\\/]/)) {
    const segment = piece.trim();
    if (segment === "" || segment === ".") continue;
    if (segment === "..") throw bad(`文件路径「${raw}」不能包含 ..`);
    if (FORBIDDEN.test(segment)) throw bad(`文件路径「${raw}」里有不能用的字符（控制字符和 < > : " | ? *）`);
    if (segment.endsWith(".")) throw bad(`文件路径「${raw}」里有一段以句点结尾，这种名字在 Windows 上存不了`);
    if (Buffer.byteLength(segment) > MAX_SEGMENT_BYTES) throw bad(`文件路径「${raw}」里有一段超过 ${MAX_SEGMENT_BYTES} 字节`);
    if (RESERVED.test(segment)) throw bad(`文件路径「${raw}」里有一段是系统保留的名字`);
    parts.push(segment);
  }
  if (parts.length === 0) throw bad(`文件路径「${raw}」里没有文件名`);
  return parts.join("/");
}

/** 同一个版本里不能有两个文件落到同一个位置。按不区分大小写比较，因为 Windows 和 macOS 的磁盘就是这样 */
export function assertNoDuplicates(paths: string[]): void {
  const seen = new Set<string>();
  for (const path of paths) {
    const key = path.toLowerCase();
    if (seen.has(key)) throw bad(`文件路径「${path}」重复了`);
    seen.add(key);
  }
}

/** 浏览器发 multipart 时会把字段名里的换行和双引号写成 %0A、%0D、%22，这里还原回去 */
export function unescapeFieldName(name: string): string {
  return name.includes("%") ? name.replace(/%0A/gi, "\n").replace(/%0D/gi, "\r").replace(/%22/g, '"') : name;
}
