import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ArtifactFile } from "@artkeep/contract/types";
import {
  buildArtifactFileHref,
  createArtifactFileIndex,
  isExternalOrSpecialUrl,
  resolveRelativePath,
} from "../src/lib/markdown-links.ts";

function makeFile(path: string, contentId: string | null = `c:${path}`): ArtifactFile {
  return {
    id: `id:${path}`,
    path,
    size: 100,
    kind: path.endsWith(".md") ? "markdown" : path.endsWith(".png") || path.endsWith(".svg") ? "image" : "other",
    contentType: "application/octet-stream",
    contentId,
  };
}

describe("Markdown 相对路径解析", () => {
  it("识别外链、协议相对地址、纯锚点与带协议的特殊地址", () => {
    for (const url of [
      "",
      "   ",
      "#section-1",
      "//cdn.example.com/a.png",
      "http://example.com/a.png",
      "https://example.com/a.png",
      "data:image/png;base64,abc",
      "mailto:hi@example.com",
      "tel:12345",
      "blob:https://example.com/1",
      "javascript:alert(1)",
    ]) {
      assert.equal(isExternalOrSpecialUrl(url), true, `expected external/special: ${url}`);
      assert.equal(resolveRelativePath("README.md", url), null, `expected null for: ${url}`);
    }

    for (const ref of ["./screenshots/01_title.png", "screenshots/01_title.png", "/screenshots/01_title.png", "../img/a.png"]) {
      assert.equal(isExternalOrSpecialUrl(ref), false, `expected relative: ${ref}`);
    }
  });

  it("解析根目录与子目录下的相对路径、根路径及查询参数/锚点", () => {
    assert.equal(resolveRelativePath("README.md", "./screenshots/01_title.png"), "screenshots/01_title.png");
    assert.equal(resolveRelativePath("README.md", "screenshots/01_title.png"), "screenshots/01_title.png");
    assert.equal(resolveRelativePath("README.md", "/screenshots/01_title.png"), "screenshots/01_title.png");
    assert.equal(resolveRelativePath("README.md", "./dad_n_me.nes?download=1#top"), "dad_n_me.nes");

    assert.equal(resolveRelativePath("docs/guide.md", "../screenshots/01_title.png"), "screenshots/01_title.png");
    assert.equal(resolveRelativePath("docs/guide.md", "./arch.svg"), "docs/arch.svg");
    assert.equal(resolveRelativePath("docs/guide.md", "nested/a.png"), "docs/nested/a.png");
    assert.equal(resolveRelativePath("docs/guide.md", "/README.md"), "README.md");
    assert.equal(resolveRelativePath("docs/sub/guide.md", "..\\..\\README.md"), "README.md");
  });

  it("拒绝越出工件根目录的相对路径", () => {
    assert.equal(resolveRelativePath("README.md", "../secret.png"), null);
    assert.equal(resolveRelativePath("docs/guide.md", "../../outside.png"), null);
    assert.equal(resolveRelativePath("README.md", "/../escape.png"), null);
    assert.equal(resolveRelativePath("README.md", "./"), null);
  });

  it("文件索引支持 URL 编码路径、字面百分号、大小写兜底与精确匹配优先", () => {
    const exactUpper = makeFile("Screenshots/Hero.PNG");
    const exactLower = makeFile("screenshots/hero.png");
    const encoded = makeFile("screenshots/截图 1.png");
    const literalPercent = makeFile("screenshots/100%.png");
    const rom = makeFile("dad_n_me.nes");
    const index = createArtifactFileIndex([exactUpper, exactLower, encoded, literalPercent, rom]);

    // 精确匹配优先于大小写不敏感兜底
    assert.equal(index.match("README.md", "./Screenshots/Hero.PNG"), exactUpper);
    assert.equal(index.match("README.md", "./screenshots/hero.png"), exactLower);

    // 大小写兜底
    assert.equal(index.match("README.md", "./DAD_N_ME.NES"), rom);

    // URL 编码的中文与空格
    assert.equal(index.match("README.md", "./screenshots/%E6%88%AA%E5%9B%BE%201.png"), encoded);

    // 文件名包含字面百分号（decodeURIComponent 失败或不同时兜底）
    assert.equal(index.match("README.md", "./screenshots/100%.png"), literalPercent);

    // 存在同名不同大小写时，如果只存在一种，大小写兜底命中
    const onlyUpper = createArtifactFileIndex([makeFile("Images/Logo.SVG")]);
    assert.equal(onlyUpper.match("docs/guide.md", "../images/logo.svg")?.path, "Images/Logo.SVG");

    // 未命中或越界返回 null
    assert.equal(index.match("README.md", "./missing.png"), null);
    assert.equal(index.match("README.md", "../dad_n_me.nes"), null);
  });

  it("buildArtifactFileHref 正确拼装带版本号和不带版本号的站内链接", () => {
    assert.equal(buildArtifactFileHref("fmguqn", "dad_n_me.nes"), "/a/fmguqn?f=dad_n_me.nes");
    assert.equal(buildArtifactFileHref("fmguqn", "screenshots/01_title.png", 2), "/a/fmguqn?v=2&f=screenshots%2F01_title.png");
    assert.equal(buildArtifactFileHref("id/1", "docs/说明.md", 3), "/a/id%2F1?v=3&f=docs%2F%E8%AF%B4%E6%98%8E.md");
  });
});
