/* 本地磁盘存储。文件放在 <数据目录>/files/<工件 ID>/<版本号>/<相对路径>。
   换成 S3 之类的对象存储时，照着这个类的接口另写一个就行。 */

import { createReadStream, mkdirSync, renameSync, rmSync, statSync, type ReadStream } from "node:fs";
import { dirname, resolve, sep } from "node:path";

export interface FileLocation {
  artifactId: string;
  versionNumber: number;
  path: string;
}

export class LocalStorage {
  readonly #root: string;

  constructor(root: string) {
    this.#root = resolve(root);
  }

  #versionDir(location: FileLocation): string {
    return resolve(this.#root, location.artifactId, String(location.versionNumber));
  }

  /** 路径在入库前已经清洗过。这里再确认一次落点确实在版本目录里 */
  #target(location: FileLocation): string {
    const dir = this.#versionDir(location);
    const target = resolve(dir, location.path);
    if (!target.startsWith(dir + sep)) throw new Error(`文件路径越界：${location.path}`);
    return target;
  }

  /** 把暂存的文件挪进某个版本。暂存目录和数据目录在同一个盘上，所以改名就是移动 */
  commit(location: FileLocation, tempPath: string): void {
    const target = this.#target(location);
    mkdirSync(dirname(target), { recursive: true });
    renameSync(tempPath, target);
  }

  size(location: FileLocation): number {
    return statSync(this.#target(location)).size;
  }

  open(location: FileLocation, range?: { start: number; end: number }): ReadStream {
    return createReadStream(this.#target(location), range);
  }

  removeArtifact(artifactId: string): void {
    rmSync(resolve(this.#root, artifactId), { recursive: true, force: true });
  }

  removeVersion(location: FileLocation): void {
    rmSync(this.#versionDir(location), { recursive: true, force: true });
  }
}
