/* 拖拽与选择文件：把文件和文件夹统一成「带相对路径的本地文件」。 */

export interface LocalFile {
  file: File;
  /** 相对路径，不以外斜杠开头 */
  path: string;
}

interface Entry {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file(callback: (file: File) => void, onError?: (error: unknown) => void): void;
  createReader(): { readEntries(callback: (entries: Entry[]) => void): void };
  fullPath?: string;
}

interface ItemWithEntry {
  webkitGetAsEntry?: () => Entry | null;
}

function readEntries(reader: { readEntries(cb: (entries: Entry[]) => void): void }): Promise<Entry[]> {
  return new Promise((resolve) => reader.readEntries(resolve));
}

async function walk(entry: Entry, base: string, out: LocalFile[]) {
  if (entry.isFile) {
    const file = await new Promise<File | null>((resolve) => {
      try {
        entry.file((f) => resolve(f), () => resolve(null));
      } catch {
        resolve(null);
      }
    });
    if (file) out.push({ file, path: base ? `${base}/${entry.name}` : entry.name });
    return;
  }
  if (!entry.isDirectory) return;
  const reader = entry.createReader();
  // readEntries 每次最多返回 100 条，要读到空数组为止
  for (;;) {
    const batch = await readEntries(reader);
    for (const child of batch) {
      await walk(child, base ? `${base}/${entry.name}` : entry.name, out);
    }
    if (batch.length === 0) break;
  }
}

function sanitize(path: string): string {
  const parts = path
    .replace(/\\/g, "/")
    .split("/")
    .map((part) => part.trim())
    .filter((part) => part !== "" && part !== "." && part !== "..");
  return parts.join("/");
}

/** 去掉所有路径的公共首段（拖进来的是一个文件夹时，路径相对于这个文件夹）。 */
function stripCommonRoot(paths: string[]): string[] {
  if (paths.length === 0) return paths;
  const split = paths.map((p) => p.split("/"));
  const first = split[0];
  if (!first || first.length < 2) return paths;
  if (split.every((parts) => parts.length >= 2 && parts[0] === first[0])) {
    return split.map((parts) => parts.slice(1).join("/"));
  }
  return paths;
}

export async function filesFromDataTransfer(data: DataTransfer): Promise<LocalFile[]> {
  const out: LocalFile[] = [];
  const items = Array.from(data.items ?? []) as unknown as (DataTransferItem & ItemWithEntry)[];
  const entries = items.filter((item) => item.kind === "file").map((item) => (item.webkitGetAsEntry ? (item.webkitGetAsEntry() as Entry | null) : null));
  if (entries.some((entry) => entry && entry.isDirectory)) {
    for (const entry of entries) {
      if (entry) {
        try {
          await walk(entry, "", out);
        } catch {
          // 读不了就跳过这一项
        }
      }
    }
    if (out.length > 0) {
      const paths = stripCommonRoot(out.map((item) => sanitize(item.path)));
      return out.map((item, i) => ({ file: item.file, path: sanitize(paths[i]) || item.file.name }));
    }
  }
  // 没有目录结构可用时退回普通文件列表
  const files = Array.from(data.files ?? []);
  const paths = files.map((file) => sanitize((file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name));
  const stripped = stripCommonRoot(paths);
  return files.map((file, i) => ({ file, path: sanitize(stripped[i]) || file.name }));
}

export function filesFromFileList(list: FileList | File[]): LocalFile[] {
  const files = Array.from(list);
  const paths = files.map((file) => sanitize((file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name));
  const stripped = stripCommonRoot(paths);
  return files.map((file, i) => ({ file, path: sanitize(stripped[i]) || file.name }));
}
