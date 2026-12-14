import type { ArtifactFile } from "./types";

export interface FileNode {
  type: "file";
  name: string;
  path: string;
  file: ArtifactFile;
}

export interface DirNode {
  type: "dir";
  name: string;
  path: string;
  children: TreeNode[];
  /** 这个目录下（含子目录）的文件数 */
  count: number;
}

export type TreeNode = FileNode | DirNode;

/** 把带相对路径的文件列表组织成目录树，同名时目录排前面。 */
export function buildTree(files: ArtifactFile[]): TreeNode[] {
  const root: DirNode = { type: "dir", name: "", path: "", children: [], count: 0 };
  for (const file of [...files].sort((a, b) => a.path.localeCompare(b.path))) {
    const parts = file.path.split("/").filter(Boolean);
    if (parts.length === 0) continue;
    let dir = root;
    dir.count += 1;
    for (const part of parts.slice(0, -1)) {
      let next = dir.children.find((node): node is DirNode => node.type === "dir" && node.name === part);
      if (!next) {
        next = { type: "dir", name: part, path: dir.path ? `${dir.path}/${part}` : part, children: [], count: 0 };
        dir.children.push(next);
      }
      next.count += 1;
      dir = next;
    }
    dir.children.push({ type: "file", name: parts[parts.length - 1], path: file.path, file });
  }
  const sortRec = (nodes: TreeNode[]) => {
    nodes.sort((a, b) => {
      if (a.type !== b.type) return a.type === "dir" ? -1 : 1;
      return a.name.localeCompare(b.name, "zh-Hans-CN", { numeric: true });
    });
    for (const node of nodes) if (node.type === "dir") sortRec(node.children);
  };
  sortRec(root.children);
  return root.children;
}

/** 展开成一行一行的结构，方便渲染：目录带缩进层级。 */
export interface TreeRow {
  node: TreeNode;
  depth: number;
}

export function flattenTree(nodes: TreeNode[], collapsed: Set<string>, depth = 0, out: TreeRow[] = []): TreeRow[] {
  for (const node of nodes) {
    out.push({ node, depth });
    if (node.type === "dir" && !collapsed.has(node.path)) flattenTree(node.children, collapsed, depth + 1, out);
  }
  return out;
}

/** 目录路径集合，默认全部展开时用不到，折叠时记录在这里。 */
export function dirPaths(nodes: TreeNode[], out: string[] = []): string[] {
  for (const node of nodes) {
    if (node.type === "dir") {
      out.push(node.path);
      dirPaths(node.children, out);
    }
  }
  return out;
}
