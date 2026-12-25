/* 不用起服务端的测试：配置文件的读写、本地文件的收集、路径安全、终端对齐、按路径找文件。 */

import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ArtifactDetail, ArtifactFile, ArtifactVersion } from "@artkeep/contract/types";
import { defaultConfigPath, normalizeServerUrl, readConfig, resolveAuth, writeConfig } from "../src/config.ts";
import { CliError } from "../src/errors.ts";
import { collectLocalPaths, defaultTitleFor, detectProjectName, safeResolveInside } from "../src/files.ts";
import { artifactUrl, locateFile, looksLikeArtifactId, mergeTags, pickVersion, shareUrl } from "../src/artifacts.ts";
import { clip, displayWidth, renderFields, renderTable } from "../src/output.ts";

const failsWith = (code: string) => (error: unknown) => error instanceof CliError && error.code === code;

/* ---------- 临时目录 ---------- */

/** 这次测试里建过的临时目录。每个测试结束后统一删掉，测试半路失败了也不留 */
const created: string[] = [];

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "artkeep-unit-"));
  created.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of created.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});

/* ---------- 样例数据 ---------- */

const file = (filePath: string, kind: ArtifactFile["kind"] = "text"): ArtifactFile => ({
  id: `f-${filePath}`,
  path: filePath,
  size: 10,
  kind,
  contentType: "text/plain",
  contentId: `f-${filePath}`,
});

const version: ArtifactVersion = {
  id: "abc123-v2",
  number: 2,
  message: "",
  createdAt: 0,
  authorId: "u1",
  source: "cli",
  mainPath: "README.md",
  files: [file("README.md"), file("docs/guide.md"), file("src/index.ts", "code"), file("数据/说明.md"), file("logo.bin", "other")],
};

const detail: ArtifactDetail = {
  artifact: {
    id: "abc123",
    title: "示例",
    description: "",
    tags: [],
    projectId: null,
    visibility: "private",
    createdById: "u1",
    createdAt: 0,
    updatedAt: 0,
    versions: [
      { ...version, id: "abc123-v1", number: 1, files: [file("README.md")] },
      { ...version, id: "abc123-v3", number: 3, files: [file("README.md")] },
    ],
  },
  projectName: null,
  comments: [],
  shares: [],
  authors: {},
};

/* ---------- 测试 ---------- */

describe("服务端地址", () => {
  it("补全协议、去掉末尾的斜杠", () => {
    assert.equal(normalizeServerUrl("localhost:8787"), "http://localhost:8787");
    assert.equal(normalizeServerUrl(" https://art.example.com/ "), "https://art.example.com");
    assert.equal(normalizeServerUrl("http://host:8787/artkeep/"), "http://host:8787/artkeep");
  });

  it("不接受空地址、别的协议和写坏的地址", () => {
    assert.throws(() => normalizeServerUrl(""), failsWith("missing_server"));
    assert.throws(() => normalizeServerUrl("ftp://host"), failsWith("invalid_server"));
    assert.throws(() => normalizeServerUrl("http://"), failsWith("invalid_server"));
  });
});

describe("本机凭证", () => {
  const ENV_KEYS = ["ARTKEEP_CONFIG", "ARTKEEP_SERVER", "ARTKEEP_TOKEN"];
  let before: NodeJS.ProcessEnv = {};

  beforeEach(() => {
    before = {};
    for (const key of ENV_KEYS) {
      before[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (before[key] === undefined) delete process.env[key];
      else process.env[key] = before[key];
    }
  });

  it("写进去再读出来：地址是规范化过的，令牌两头的空白去掉", () => {
    const configPath = path.join(tempDir(), "home", ".artkeep");
    writeConfig({ server: "localhost:8787/", token: " artkeep_ak_abc " }, configPath);
    assert.deepEqual(readConfig(configPath), {
      server: "http://localhost:8787",
      token: "artkeep_ak_abc",
      user: undefined,
      keyPrefix: undefined,
    });
    // 权限只给本人
    if (process.platform !== "win32") assert.equal(fs.statSync(configPath).mode & 0o777, 0o600);
  });

  it("文件不存在时返回 null；写坏了就报错，并提示重新登录", () => {
    const dir = tempDir();
    assert.equal(readConfig(path.join(dir, "none")), null);
    const broken = path.join(dir, "broken");
    fs.writeFileSync(broken, "{ 不是 JSON");
    assert.throws(() => readConfig(broken), failsWith("config_corrupt"));
  });

  it("取值的顺序：命令行 > 环境变量 > 配置文件；都没有就提示先登录", () => {
    const dir = tempDir();
    const configPath = path.join(dir, ".artkeep");
    writeConfig({ server: "http://saved.example", token: "saved-token" }, configPath);

    assert.throws(() => resolveAuth({ configPath: path.join(dir, "none") }), failsWith("not_logged_in"));
    assert.deepEqual(resolveAuth({ configPath }), { server: "http://saved.example", token: "saved-token" });

    process.env.ARTKEEP_SERVER = "env.example";
    process.env.ARTKEEP_TOKEN = "env-token";
    assert.deepEqual(resolveAuth({ configPath }), { server: "http://env.example", token: "env-token" });

    assert.deepEqual(resolveAuth({ configPath, server: "flag.example", token: "flag-token" }), {
      server: "http://flag.example",
      token: "flag-token",
    });
  });

  it("配置文件的位置可以由环境变量指定", () => {
    const configPath = path.join(tempDir(), ".artkeep");
    process.env.ARTKEEP_CONFIG = configPath;
    assert.equal(defaultConfigPath(), configPath);
    assert.equal(readConfig(configPath), null);
  });
});

describe("收集本地文件", () => {
  /** 一个像项目的目录：网页、子目录里的文档、版本库、依赖目录、环境配置文件 */
  const make = () => {
    const root = tempDir();
    const site = path.join(root, "site");
    for (const dir of ["assets", ".git", path.join("node_modules", "pkg")]) {
      fs.mkdirSync(path.join(site, dir), { recursive: true });
    }
    fs.writeFileSync(path.join(site, "index.html"), "1");
    fs.writeFileSync(path.join(site, "assets", "notes.md"), "12");
    fs.writeFileSync(path.join(site, ".git", "config"), "x");
    fs.writeFileSync(path.join(site, "node_modules", "pkg", "index.js"), "x");
    fs.writeFileSync(path.join(site, ".env"), "SECRET=1");
    fs.writeFileSync(path.join(site, ".env.example"), "SECRET=");
    return { root, site };
  };

  it("目录里的文件按相对路径保留，统一用正斜杠；跳过 .git、node_modules 和 .env，模板文件照常发布", () => {
    const { site } = make();
    assert.deepEqual(
      collectLocalPaths([site]).map((item) => [item.relPath, item.size]),
      [
        [".env.example", 7],
        ["assets/notes.md", 2],
        ["index.html", 1],
      ],
    );
  });

  it("显式写出 .env 的路径时不过滤", () => {
    const { site } = make();
    assert.deepEqual(collectLocalPaths([path.join(site, ".env")]).map((item) => item.relPath), [".env"]);
  });

  it("几个路径一起发布时，每个目录里的文件都带上目录名；重名、找不到、空目录都要报错", () => {
    const { root, site } = make();
    const both = collectLocalPaths([site, path.join(site, "assets")]);
    assert.deepEqual(both.map((item) => item.relPath), ["assets/notes.md", "site/.env.example", "site/assets/notes.md", "site/index.html"]);

    assert.throws(() => collectLocalPaths([site, site]), failsWith("duplicate_path"));
    assert.throws(() => collectLocalPaths([path.join(root, "nope")]), failsWith("path_not_found"));
    assert.throws(() => collectLocalPaths([]), failsWith("empty_paths"));

    const empty = path.join(root, "empty");
    fs.mkdirSync(empty);
    assert.throws(() => collectLocalPaths([empty]), failsWith("empty_directory"));
  });

  it("默认标题用文件名（去掉后缀）或目录名", () => {
    const { root, site } = make();
    assert.equal(defaultTitleFor(path.join(site, "index.html")), "index");
    assert.equal(defaultTitleFor(site), "site");
    assert.equal(defaultTitleFor(path.join(root, "还不存在")), "还不存在");
  });

  it("在 git 仓库里就把仓库所在的目录名当项目名", () => {
    const repo = path.join(tempDir(), "my-repo");
    fs.mkdirSync(path.join(repo, ".git"), { recursive: true });
    fs.mkdirSync(path.join(repo, "reports", "q1"), { recursive: true });
    fs.writeFileSync(path.join(repo, "reports", "q1", "a.md"), "1");
    assert.equal(detectProjectName(path.join(repo, "reports", "q1", "a.md")), "my-repo");
    assert.equal(detectProjectName(path.join(repo, "reports")), "my-repo");
  });
});

describe("下载落盘的路径", () => {
  it("只接受目录里面的相对路径", () => {
    const root = path.resolve("out");
    assert.equal(safeResolveInside(root, "a/b.txt"), path.join(root, "a", "b.txt"));
    assert.throws(() => safeResolveInside(root, "../escape.txt"), failsWith("unsafe_path"));
    assert.throws(() => safeResolveInside(root, "a/../../escape.txt"), failsWith("unsafe_path"));
    assert.throws(() => safeResolveInside(root, "C:/Windows/system32"), failsWith("unsafe_path"));
    assert.throws(() => safeResolveInside(root, ""), failsWith("unsafe_path"));
  });
});

describe("终端输出", () => {
  it("汉字算两列，截断也按显示宽度来", () => {
    assert.equal(displayWidth("数据表"), 6);
    assert.equal(displayWidth("v1"), 2);
    assert.equal(clip("季度报告", 8), "季度报告");
    assert.equal(clip("季度报告", 5), "季度…");
  });

  it("表格每一列按显示宽度对齐，中文和英文混排也不歪", () => {
    const table = renderTable(
      [{ title: "ID" }, { title: "标题" }, { title: "版本", align: "right" }],
      [
        ["m5qswd", "数据表", "v1"],
        ["2rk5wr", "季度报告", "v2"],
      ],
    );
    const [header, first, second] = table.split("\n");
    // 「版本」这一列右对齐，所以比每一格里内容结束的位置
    const endOf = (line: string, cell: string) => displayWidth(line.slice(0, line.indexOf(cell) + cell.length));
    assert.equal(endOf(header, "版本"), endOf(first, "v1"));
    assert.equal(endOf(first, "v1"), endOf(second, "v2"));
  });

  it("名字和值对齐", () => {
    assert.equal(renderFields([["账号", "王小明"], ["服务端", "http://localhost"]]), "  账号    王小明\n  服务端  http://localhost");
  });
});

describe("找工件、找版本、找文件", () => {
  it("工件 ID 是 6 位，用的是短 ID 的字符表", () => {
    assert.equal(looksLikeArtifactId("k3f9x2"), true);
    assert.equal(looksLikeArtifactId(" K3F9X2 "), false);
    assert.equal(looksLikeArtifactId("report"), false);
    assert.equal(looksLikeArtifactId("abc1234"), false);
  });

  it("不指定就是最新的版本，没有的版本报错时说清有哪些", () => {
    assert.equal(pickVersion(detail).number, 3);
    assert.equal(pickVersion(detail, 1).number, 1);
    assert.throws(() => pickVersion(detail, 2), /没有 v2，现在的版本是 v1 到 v3/);
  });

  it("按路径找文件：先找完全一样的，再不分大小写，再按结尾匹配", () => {
    assert.equal(locateFile(version, "README.md").path, "README.md");
    assert.equal(locateFile(version, "readme.md").path, "README.md");
    assert.equal(locateFile(version, "guide.md").path, "docs/guide.md");
    assert.equal(locateFile(version, "docs\\guide.md").path, "docs/guide.md");
    assert.equal(locateFile(version, "./src/index.ts").path, "src/index.ts");
    assert.equal(locateFile(version, "说明.md").path, "数据/说明.md");
  });

  it("找不到、对得上好几个、路径不合法，各说各的原因", () => {
    const notFound = (error: unknown) => error instanceof CliError && error.code === "file_not_found" && error.message.includes("README.md");
    assert.throws(() => locateFile(version, "nope.txt"), notFound);
    // 两处各有一个 index.ts：只写文件名对不上是哪一个
    assert.throws(() => locateFile({ ...version, files: [...version.files, file("tools/index.ts", "code")] }, "index.ts"), failsWith("ambiguous_path"));
    assert.throws(() => locateFile(version, "../README.md"), failsWith("bad_path"));
  });

  it("网页地址带上版本和文件", () => {
    assert.equal(artifactUrl("http://host", "abc123"), "http://host/a/abc123");
    assert.equal(artifactUrl("http://host", "abc123", { version: 2, path: "docs/guide.md" }), "http://host/a/abc123?v=2&f=docs%2Fguide.md");
    assert.equal(shareUrl("http://host", "tok123"), "http://host/s/tok123");
  });

  it("mergeTags 支持增删、去重、忽略大小写、去除 # 且限制最多 8 个", () => {
    assert.deepEqual(mergeTags(["周报", "Draft"], ["#final", "FINAL", "  "], ["DRAFT"]), ["周报", "final"]);
    assert.deepEqual(mergeTags(["周报", "Draft"], ["draft"], ["DRAFT"]), ["周报", "draft"]);
    assert.deepEqual(mergeTags(["a", "b"], ["B", "c", "#d"]), ["a", "b", "c", "d"]);
    assert.deepEqual(mergeTags(["a", "b"], [], ["a", "B"]), []);
    assert.throws(() => mergeTags(["1", "2", "3", "4", "5", "6"], ["7", "8", "9"]), failsWith("bad_tags"));
  });
});
