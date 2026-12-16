import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ArtifactFile, ArtifactVersion } from "@artkeep/contract/types";
import { diffVersions, summarize } from "../src/lib/diff.ts";

function file(path: string, contentId: string | null, sha256?: string, size = 10): ArtifactFile {
  return { id: contentId ?? path, path, size, kind: "json", contentType: "application/json", contentId, sha256 };
}

function version(number: number, ...files: ArtifactFile[]): ArtifactVersion {
  return { id: `v${number}`, number, message: "", createdAt: 0, authorId: "user", source: "web", mainPath: files[0].path, files };
}

const hashA = "a".repeat(64);
const hashB = "b".repeat(64);

describe("按文件对比版本", () => {
  it("相同内容重新上传保留未变状态，同长不同内容仍标为修改，增删按路径计算", () => {
    const v1 = version(1, file("first.json", "f1", hashA), file("page.json", "f2", hashA), file("old.json", "f3", hashB));
    const v2 = version(2, file("first.json", "f4", hashA), file("page.json", "f5", hashB), file("new.json", "f6", hashB));
    const changes = diffVersions(v1, v2);
    assert.deepEqual(changes.map(({ path, status }) => [path, status]), [
      ["first.json", "unchanged"],
      ["new.json", "added"],
      ["old.json", "removed"],
      ["page.json", "modified"],
    ]);
    assert.deepEqual(summarize(changes), { added: 1, removed: 1, modified: 1, unchanged: 1 });
    assert.equal(summarize(diffVersions(null, v1)).added, 3);
  });

  it("旧响应和模拟数据缺少任一摘要时，沿用大小和 contentId 比较", () => {
    const status = (a: ArtifactFile, b: ArtifactFile) => diffVersions(version(1, a), version(2, b))[0].status;
    const old = file("data.json", "f1");
    assert.equal(status(old, file("data.json", "f1", hashA)), "unchanged");
    assert.equal(status(file("data.json", "f1", hashA), file("data.json", "f2")), "modified");
    assert.equal(status(old, file("data.json", "f2")), "modified");
    assert.equal(status(old, file("data.json", "f1", undefined, 11)), "modified");
    assert.equal(status(file("data.json", null), file("data.json", null)), "unchanged");
  });
});
