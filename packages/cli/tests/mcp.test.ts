/* 本地 MCP 服务对着一个真实的服务端进程跑：用官方的客户端拉起 artkeep mcp，通过 stdio 调用八个工具。 */

import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { CLI, cleanEnv, startSite, writeFixtures, type Site } from "./harness.ts";

interface ToolResult {
  isError?: boolean;
  content: { type: string; text: string }[];
}

interface Agent {
  client: Client;
  /** 标准错误上的输出：协议之外的提示都该在这里 */
  stderr(): string;
  call(name: string, args: Record<string, unknown>): Promise<ToolResult>;
  /** 调用工具，把第一段文字按 JSON 解析 */
  data(name: string, args: Record<string, unknown>): Promise<Record<string, any>>;
  close(): Promise<void>;
}

/** 起一个 MCP 服务进程并连上。工作目录就是它允许读取的目录 */
async function connect(site: Site, env: NodeJS.ProcessEnv = {}): Promise<Agent> {
  // 子进程的环境变量不能有 undefined 的值
  const childEnv: Record<string, string> = {};
  for (const [key, value] of Object.entries({ ...cleanEnv(), ...site.cliEnv(env) })) {
    if (value !== undefined) childEnv[key] = value;
  }
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [CLI, "mcp"],
    cwd: site.dir,
    env: childEnv,
    stderr: "pipe",
  });
  let logged = "";
  transport.stderr?.on("data", (chunk: Buffer) => {
    logged += chunk.toString("utf8");
  });
  const client = new Client({ name: "测试用的 agent", version: "0.0.0" });
  await client.connect(transport);
  const call = async (name: string, args: Record<string, unknown>) => (await client.callTool({ name, arguments: args })) as ToolResult;
  return {
    client,
    stderr: () => logged,
    call,
    async data(name, args) {
      const result = await call(name, args);
      assert.equal(result.isError, undefined, result.content.map((item) => item.text).join("\n"));
      return JSON.parse(result.content[0].text) as Record<string, any>;
    },
    close: () => client.close(),
  };
}

describe("本地 MCP 服务", () => {
  let site: Site;
  let fixtures: string;
  let agent: Agent;
  let reportId: string;

  const openShare = (token: string) =>
    fetch(`${site.base}/api/shared/${token}/access`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });

  before(async () => {
    site = await startSite();
    fixtures = writeFixtures(site.dir);
    agent = await connect(site);
  });

  after(async () => {
    await agent.close();
    await site.close();
  });

  it("提供十一个工具，名称和规格里的一致，只读的和会删东西的都标了出来", async () => {
    const { tools } = await agent.client.listTools();
    assert.deepEqual(
      tools.map((tool) => tool.name).sort(),
      [
        "comment_create",
        "comment_list",
        "delete_artifact",
        "download_artifact",
        "list_artifacts",
        "open_artifact",
        "publish_artifact",
        "read_artifact",
        "set_artifact_visibility",
        "share_artifact",
        "update_artifact",
      ],
    );
    const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]));
    for (const name of ["list_artifacts", "read_artifact", "comment_list", "open_artifact"]) {
      assert.equal(byName[name].annotations?.readOnlyHint, true, name);
    }
    assert.equal(byName.delete_artifact.annotations?.destructiveHint, true);
    assert.equal(byName.publish_artifact.annotations?.readOnlyHint, false);
    assert.equal(byName.download_artifact.annotations?.readOnlyHint, false);
    for (const tool of tools) assert.ok(tool.description && tool.description.length > 10, `${tool.name} 要有说明`);
    assert.ok(Object.keys(byName.publish_artifact.inputSchema.properties ?? {}).includes("baseline"), "发布工具的参数要写在协议里");
    const pathProp = (byName.publish_artifact.inputSchema.properties as Record<string, { description?: string }>).path;
    assert.match(pathProp.description ?? "", /优先传绝对路径/);
    assert.ok((pathProp.description ?? "").includes(fs.realpathSync(site.dir)), "参数说明里应暴露当前允许根目录");
    const outProp = (byName.download_artifact.inputSchema.properties as Record<string, { description?: string }>).out;
    assert.ok((outProp.description ?? "").includes(fs.realpathSync(site.dir)), "下载目标目录的说明里也应暴露允许根目录");
    assert.deepEqual(byName.download_artifact.inputSchema.required?.includes("out"), true, "out 必须填");
  });

  it("带着给 agent 的使用说明", async () => {
    const instructions = agent.client.getInstructions() ?? "";
    assert.match(instructions, /Artkeep/);
    assert.match(instructions, /优先传绝对路径/);
    assert.match(instructions, /download_artifact/);
  });

  it("publish_artifact 发布目录，read_artifact 读回信息和文件内容", async () => {
    const published = await agent.data("publish_artifact", {
      path: "site",
      title: "季度报告",
      tags: ["财务"],
      description: "第一季度的收入",
    });
    assert.equal(published.title, "季度报告");
    assert.equal(published.visibility, "private");
    assert.equal(published.version, 1);
    assert.equal(published.appended, false);
    assert.equal(published.fileCount, 5);
    assert.equal(published.mainPath, "assets/notes.md");
    assert.equal(published.url, `${site.base}/a/${published.id}`);
    assert.deepEqual(published.files, [".env.example", "assets/notes.md", "data.csv", "index.html", "logo.bin"]);
    reportId = published.id;

    // 服务端把来源记成了 MCP
    const detail = (await (await site.api("GET", `/artifacts/${reportId}`)).json()) as Record<string, any>;
    assert.equal(detail.artifact.versions[0].source, "mcp");
    assert.deepEqual(detail.artifact.tags, ["财务"]);

    const meta = await agent.data("read_artifact", { id: reportId });
    assert.equal(meta.title, "季度报告");
    assert.equal(meta.creator, "王小明");
    assert.equal(meta.version, 1);
    assert.equal(meta.mainPath, "assets/notes.md");
    assert.equal(meta.files.length, 5);
    assert.deepEqual(meta.comments, []);
    assert.equal(meta.versions[0].message, "首次发布");

    const file = await agent.call("read_artifact", { id: reportId, path: "data.csv" });
    assert.equal(file.isError, undefined);
    assert.deepEqual(JSON.parse(file.content[0].text), {
      path: "data.csv",
      version: 1,
      kind: "csv",
      sizeBytes: fs.statSync(path.join(fixtures, "data.csv")).size,
      offset: 0,
      truncated: false,
      nextOffset: null,
    });
    assert.equal(file.content[1].text, "月份,收入\n1月,100\n2月,112\n", "正文原样给出，不转义");
  });

  it("publish_artifact 带 artifactId 是追加版本；baseline 比线上旧时拒绝", async () => {
    fs.writeFileSync(path.join(fixtures, "data.csv"), "月份,收入\n1月,100\n2月,112\n3月,125\n");
    const appended = await agent.data("publish_artifact", { path: "site", artifactId: reportId, message: "补上三月的收入", baseline: 1 });
    assert.equal(appended.version, 2);
    assert.equal(appended.appended, true);
    assert.equal(appended.url, `${site.base}/a/${reportId}`);

    // 另一个 agent 手里还是 v1 的信息：直接发会被拒绝，免得盖掉刚追加的版本
    const stale = await agent.call("publish_artifact", { path: "site", artifactId: reportId, baseline: 1 });
    assert.equal(stale.isError, true);
    assert.match(stale.content[0].text, /线上已经到 v2，你读的是 v1/);
    assert.equal((await agent.data("read_artifact", { id: reportId })).version, 2, "被拒绝的那次没有产生新版本");
  });

  it("读旧版本的文件；二进制文件读不成文本时给出能在浏览器里打开的地址", async () => {
    const old = await agent.call("read_artifact", { id: reportId, path: "data.csv", version: 1 });
    assert.equal(old.content[1].text, "月份,收入\n1月,100\n2月,112\n");

    const binary = await agent.call("read_artifact", { id: reportId, path: "logo.bin" });
    assert.equal(binary.isError, true);
    assert.match(binary.content[0].text, /logo\.bin.*没法直接当成文本读取/);
    assert.match(binary.content[0].text, /download_artifact/);
    assert.match(binary.content[0].text, new RegExp(`${site.base}/a/${reportId}\\?v=2&f=logo\\.bin`));

    const missing = await agent.call("read_artifact", { id: reportId, path: "nope.txt" });
    assert.equal(missing.isError, true);
    assert.match(missing.content[0].text, /没有「nope.txt」/);
    const unknown = await agent.call("read_artifact", { id: "zzzzzz" });
    assert.match(unknown.content[0].text, /工件不存在/);
  });

  it("大文件分段读取，用 nextOffset 接着读能拼回完整内容", async () => {
    const big = path.join(site.dir, "big.txt");
    const content = `${"甲乙丙丁".repeat(80 * 1024)}\n末尾的内容\n`;
    fs.writeFileSync(big, content);
    const published = await agent.data("publish_artifact", { path: "big.txt", title: "大文件" });

    const pieces: string[] = [];
    let offset = 0;
    let firstMeta: Record<string, unknown> = {};
    let lastMeta: Record<string, unknown> = {};
    for (;;) {
      const result = await agent.call("read_artifact", { id: published.id, path: "big.txt", offset });
      assert.equal(result.isError, undefined);
      const meta = JSON.parse(result.content[0].text) as Record<string, any>;
      if (pieces.length === 0) firstMeta = meta;
      lastMeta = meta;
      assert.ok(!result.content[1].text.includes("\uFFFD"), "正好切在字中间时不会留下半个字");
      pieces.push(result.content[1].text);
      if (meta.nextOffset === null) break;
      assert.ok(meta.nextOffset > offset, "nextOffset 要往前走");
      offset = meta.nextOffset;
    }
    assert.deepEqual(firstMeta, {
      path: "big.txt",
      version: 1,
      kind: "text",
      sizeBytes: fs.statSync(big).size,
      offset: 0,
      truncated: true,
      nextOffset: 256 * 1024 - 1,
    });
    assert.equal(pieces.length, 4);
    assert.equal(pieces.join(""), content, "各段拼起来和原文件一模一样");
    assert.equal(pieces[0].length < 80 * 1024 * 4, true);
    assert.equal(lastMeta.truncated, false);
    assert.equal(lastMeta.nextOffset, null);

    const beyond = await agent.call("read_artifact", { id: published.id, path: "big.txt", offset: fs.statSync(big).size });
    assert.equal(beyond.isError, true);
    assert.match(beyond.content[0].text, /offset .* 超出文件大小/);
  });

  it("常见图片以 MCP 图片内容块返回，超过 8 MiB 时引导下载", async () => {
    const bytes = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    );
    fs.writeFileSync(path.join(site.dir, "pixel.png"), bytes);
    const published = await agent.data("publish_artifact", { path: "pixel.png", title: "测试图片" });
    const result = await agent.call("read_artifact", { id: published.id, path: "pixel.png" });
    assert.equal(result.isError, undefined);
    assert.deepEqual(JSON.parse(result.content[0].text), {
      path: "pixel.png",
      version: 1,
      kind: "image",
      sizeBytes: bytes.length,
      mimeType: "image/png",
    });
    assert.deepEqual(result.content[1], { type: "image", data: bytes.toString("base64"), mimeType: "image/png" });

    fs.writeFileSync(path.join(site.dir, "huge.png"), Buffer.alloc(8 * 1024 * 1024 + 1, 0));
    const huge = await agent.data("publish_artifact", { path: "huge.png", title: "超限图片" });
    const refused = await agent.call("read_artifact", { id: huge.id, path: "huge.png" });
    assert.equal(refused.isError, true);
    assert.match(refused.content[0].text, /超过 MCP 直接返回图片的 8\.0 MB 上限/);
    assert.match(refused.content[0].text, /download_artifact/);

    await agent.data("delete_artifact", { id: published.id, confirm: true });
    await agent.data("delete_artifact", { id: huge.id, confirm: true });
  });

  it("download_artifact 按版本内相对路径保存到本地，默认不覆盖已有文件", async () => {
    const root = fs.realpathSync(site.dir);
    const singleOut = path.join(site.dir, "downloads-single");
    const single = await agent.data("download_artifact", { id: reportId, path: "data.csv", out: "downloads-single" });
    assert.equal(single.id, reportId);
    assert.equal(single.version, 2);
    assert.equal(single.out, path.join(root, "downloads-single"));
    assert.equal(single.fileCount, 1);
    assert.equal(single.filesTruncated, false);
    assert.deepEqual(single.files, [
      {
        path: "data.csv",
        localPath: path.join(root, "downloads-single", "data.csv"),
        sizeBytes: fs.statSync(path.join(fixtures, "data.csv")).size,
      },
    ]);
    assert.equal(fs.readFileSync(path.join(singleOut, "data.csv"), "utf8"), fs.readFileSync(path.join(fixtures, "data.csv"), "utf8"));

    const allOut = path.join(site.dir, "downloads-all");
    const all = await agent.data("download_artifact", { id: reportId, out: allOut });
    assert.equal(all.fileCount, 5);
    assert.equal(fs.readFileSync(path.join(allOut, "assets", "notes.md"), "utf8"), "# 备注\n\n数据来自财务系统。\n");
    assert.deepEqual(fs.readFileSync(path.join(allOut, "logo.bin")), fs.readFileSync(path.join(fixtures, "logo.bin")));
    assert.equal(fs.readFileSync(path.join(allOut, ".env.example"), "utf8"), "SECRET=\n");

    fs.writeFileSync(path.join(allOut, "data.csv"), "本地修改");
    const refused = await agent.call("download_artifact", { id: reportId, out: allOut });
    assert.equal(refused.isError, true);
    assert.match(refused.content[0].text, /已经存在[\s\S]*overwrite: true/);
    assert.equal(fs.readFileSync(path.join(allOut, "data.csv"), "utf8"), "本地修改", "拒绝时不会改动已有文件");

    const overwritten = await agent.data("download_artifact", { id: reportId, out: allOut, overwrite: true });
    assert.equal(overwritten.fileCount, 5);
    assert.equal(fs.readFileSync(path.join(allOut, "data.csv"), "utf8"), fs.readFileSync(path.join(fixtures, "data.csv"), "utf8"));
  });

  it("download_artifact 拒绝写到允许根目录外，也不能通过符号链接绕出去", async () => {
    const outside = fs.mkdtempSync(path.join(site.dir, "..", `artkeep-outside-download-${process.pid}-`));
    try {
      const refused = await agent.call("download_artifact", { id: reportId, path: "data.csv", out: outside });
      assert.equal(refused.isError, true);
      assert.match(refused.content[0].text, /不在允许写入的目录里.*ARTKEEP_MCP_ROOT/);
      assert.deepEqual(fs.readdirSync(outside), []);

      if (process.platform !== "win32") {
        const link = path.join(site.dir, "escape-link");
        fs.symlinkSync(outside, link, "dir");
        try {
          const escaped = await agent.call("download_artifact", { id: reportId, path: "data.csv", out: "escape-link" });
          assert.equal(escaped.isError, true);
          assert.match(escaped.content[0].text, /不在允许写入的目录里/);
          assert.deepEqual(fs.readdirSync(outside), []);
        } finally {
          fs.rmSync(link, { force: true });
        }
      }
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });

  it("list_artifacts 按关键词和标签筛，带着链接", async () => {
    const all = await agent.data("list_artifacts", {});
    assert.equal(all.total, 2);
    const report = all.items.find((item: { title: string }) => item.title === "季度报告");
    assert.equal(report.id, reportId);
    assert.equal(report.latestVersion, 2);
    assert.equal(report.creator, "王小明");
    assert.equal(report.project, null);
    assert.equal(report.url, `${site.base}/a/${reportId}`);

    assert.deepEqual((await agent.data("list_artifacts", { tag: "财务" })).items.map((item: { title: string }) => item.title), ["季度报告"]);
    assert.deepEqual((await agent.data("list_artifacts", { q: "大文件" })).items.map((item: { title: string }) => item.title), ["大文件"]);
    assert.deepEqual((await agent.data("list_artifacts", { limit: 1 })).items.length, 1);
  });

  it("comment_create 写评论，comment_list 和 read_artifact 都能看到", async () => {
    const created = await agent.data("comment_create", { id: reportId, body: "三月的数据好像少了一行，麻烦核对一下。" });
    assert.equal(created.versionNumber, 2, "不写版本号就是最新的版本");
    assert.equal(created.byAgent, true);
    await agent.data("comment_create", { id: reportId, body: "第一版的备注", versionNumber: 1 });

    const list = await agent.data("comment_list", { id: reportId });
    assert.equal(list.latestVersion, 2);
    // 按写的先后排，读起来像一段对话
    assert.deepEqual(
      list.comments.map((comment: Record<string, any>) => [comment.versionNumber, comment.author, comment.byAgent, comment.body]),
      [
        [2, "王小明", true, "三月的数据好像少了一行，麻烦核对一下。"],
        [1, "王小明", true, "第一版的备注"],
      ],
    );
    const embedded = (await agent.data("read_artifact", { id: reportId })).comments;
    assert.deepEqual(embedded.map((comment: Record<string, any>) => comment.body), list.comments.map((comment: Record<string, any>) => comment.body));

    const bad = await agent.call("comment_create", { id: reportId, body: "写在不存在的版本上", versionNumber: 99 });
    assert.equal(bad.isError, true);
    assert.match(bad.content[0].text, /版本不存在/);
  });

  it("share_artifact 创建和撤回分享链接", async () => {
    const shared = await agent.data("share_artifact", { id: reportId, expiresDays: 7 });
    const firstToken = shared.url.split("/s/")[1];
    assert.equal(shared.url, `${site.base}/s/${firstToken}`);
    assert.equal(shared.hasPassphrase, false);
    assert.equal(shared.allowDownload, true);
    assert.ok(shared.expiresAt && Date.parse(shared.expiresAt) > Date.now());
    assert.equal((await openShare(firstToken)).status, 200, "不登录就能打开");

    const locked = await agent.data("share_artifact", { id: reportId, passphrase: "abc123", allowDownload: false });
    const lockedToken = locked.url.split("/s/")[1];
    assert.equal(locked.hasPassphrase, true);
    assert.equal(locked.allowDownload, false);
    assert.equal((await openShare(lockedToken)).status, 403, "要口令");

    // 只撤回一条
    const one = await agent.data("share_artifact", { id: reportId, stop: true, shareId: locked.id });
    assert.deepEqual(one.revoked, [{ id: locked.id, url: locked.url }]);
    assert.equal((await openShare(lockedToken)).status, 410);
    assert.equal((await openShare(firstToken)).status, 200, "别的链接不受影响");

    // 不指定就撤回所有还有效的
    const rest = await agent.data("share_artifact", { id: reportId, stop: true });
    assert.deepEqual(rest.revoked.map((item: { url: string }) => item.url), [`${site.base}/s/${firstToken}`]);
    assert.equal((await openShare(firstToken)).status, 410);

    const unknown = await agent.call("share_artifact", { id: "zzzzzz" });
    assert.match(unknown.content[0].text, /工件不存在/);
  });

  it("open_artifact 返回网页地址", async () => {
    const result = await agent.data("open_artifact", { id: reportId, path: "index.html" });
    assert.equal(result.url, `${site.base}/a/${reportId}?v=2&f=index.html`);
    assert.equal(result.title, "季度报告");
    assert.equal(result.opened, false, "测试里关掉了自动打开浏览器");
  });

  it("delete_artifact 要带上 confirm 才删", async () => {
    const refused = await agent.call("delete_artifact", { id: reportId });
    assert.equal(refused.isError, true);
    assert.match(refused.content[0].text, /「季度报告」有 2 个版本.*confirm: true/);
    assert.equal((await site.api("GET", `/artifacts/${reportId}`)).status, 200);

    assert.deepEqual(await agent.data("delete_artifact", { id: reportId, confirm: true }), { ok: true, id: reportId, title: "季度报告" });
    assert.equal((await site.api("GET", `/artifacts/${reportId}`)).status, 404);
  });

  it("参数不合规时在协议这一层就被拦下，不会打到服务端", async () => {
    /** 协议层的拒绝：有的错误抛出来，有的作为出错的结果返回 */
    const rejected = async (args: Record<string, unknown>, name = "publish_artifact") => {
      try {
        const result = (await agent.client.callTool({ name, arguments: args })) as ToolResult;
        assert.equal(result.isError, true, JSON.stringify(result));
        return result.content[0].text;
      } catch (error) {
        return (error as Error).message;
      }
    };
    const before = (await agent.data("list_artifacts", {})).total;

    assert.match(await rejected({ title: "没有给路径" }), /path/);
    assert.match(await rejected({ path: "" }), /path|>=1|too_small/i);
    assert.match(await rejected({ path: "   " }), /请提供要发布的文件或目录路径/);
    assert.match(await rejected({ path: "site", tags: ["一", "二", "三", "四", "五", "六", "七", "八", "九"] }), /tags/);
    assert.match(await rejected({ path: "site", title: "x".repeat(121) }), /title/);
    assert.match(await rejected({ id: "abc123", expiresDays: 0 }, "share_artifact"), /expiresDays/);
    assert.match(await rejected({}, "没有这个工具"), /没有这个工具|Unknown tool|not found/i);

    assert.equal((await agent.data("list_artifacts", {})).total, before, "被拒绝的调用没有产生新工件");
  });

  it("只能发布启动目录里的文件；换了 ARTKEEP_MCP_ROOT 就以它为准", async () => {
    const outside = path.join(site.dir, "..", `artkeep-outside-${process.pid}`);
    fs.mkdirSync(outside, { recursive: true });
    try {
      fs.writeFileSync(path.join(outside, "secret.txt"), "不该被传上去的内容");
      const refused = await agent.call("publish_artifact", { path: outside, title: "外面的文件" });
      assert.equal(refused.isError, true);
      assert.match(refused.content[0].text, /不在允许读取的目录里.*ARTKEEP_MCP_ROOT/);

      // 用符号链接或者 .. 绕出去也不行
      const sneaky = await agent.call("publish_artifact", { path: path.join(site.dir, "..", path.basename(outside), "secret.txt") });
      assert.equal(sneaky.isError, true);

      const scoped = await connect(site, { ARTKEEP_MCP_ROOT: outside });
      try {
        const allowed = await scoped.data("publish_artifact", { path: outside, title: "换个目录" });
        assert.equal(allowed.fileCount, 1);

        // 启动目录（site.dir）和 ARTKEEP_MCP_ROOT 不同时，相对路径也按 ARTKEEP_MCP_ROOT 解析
        const byRelative = await scoped.data("publish_artifact", { path: "secret.txt", title: "相对路径" });
        assert.equal(byRelative.fileCount, 1);
        assert.deepEqual(byRelative.files, ["secret.txt"]);

        const escaped = await scoped.call("publish_artifact", { path: path.join("..", path.basename(site.dir), "site") });
        assert.equal(escaped.isError, true);
        assert.match(escaped.content[0].text, /不在允许读取的目录里/);

        // 相对路径找不到时，明确告知是按允许根目录解析并提示改传绝对路径
        const missingRel = await scoped.call("publish_artifact", { path: "docs/missing.md" });
        assert.equal(missingRel.isError, true);
        assert.match(missingRel.content[0].text, /找不到文件或目录/);
        assert.match(missingRel.content[0].text, /允许根目录/);
        assert.match(missingRel.content[0].text, /改传绝对路径/);

        // 工具描述动态暴露当前的 ARTKEEP_MCP_ROOT
        const { tools: scopedTools } = await scoped.client.listTools();
        const publishTool = scopedTools.find((tool) => tool.name === "publish_artifact")!;
        assert.ok((publishTool.description ?? "").includes(fs.realpathSync(outside)));
      } finally {
        await scoped.close();
      }
    } finally {
      fs.rmSync(outside, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
    }
  });

  it("凭证有问题时照样能启动，但会在标准错误上说一声", async () => {
    const broken = await connect(site, { ARTKEEP_TOKEN: "artkeep_ak_wrong" });
    try {
      for (let waited = 0; waited < 50 && !broken.stderr().includes("凭证没有效"); waited += 1) await delay(100);
      assert.match(broken.stderr(), /artkeep mcp: 连不上服务端，或者凭证没有效/);
      const { tools } = await broken.client.listTools();
      assert.equal(tools.length, 11);
      const failed = await broken.call("list_artifacts", {});
      assert.equal(failed.isError, true);
      assert.match(failed.content[0].text, /密钥没有效/);
    } finally {
      await broken.close();
    }
  });

  it("没有凭证时启动不了：提示写在标准错误上，标准输出只有协议消息", async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [CLI, "mcp"],
      cwd: site.dir,
      env: { ...cleanEnv(), ARTKEEP_CONFIG: path.join(site.dir, "home", ".artkeep") },
      stderr: "pipe",
    });
    let logged = "";
    transport.stderr?.on("data", (chunk: Buffer) => {
      logged += chunk.toString("utf8");
    });
    const client = new Client({ name: "测试用的 agent", version: "0.0.0" });
    await assert.rejects(client.connect(transport));
    for (let waited = 0; waited < 50 && !logged.includes("还没有登录"); waited += 1) await delay(100);
    assert.match(logged, /artkeep: 还没有登录 Artkeep/);
  });

  it("set_artifact_visibility 可切换可见范围，list_artifacts 支持按可见范围筛选", async () => {
    const created = await agent.data("publish_artifact", { path: "site/index.html", title: "MCP 可见性测试" });
    assert.equal(created.visibility, "private");

    const opened = await agent.data("set_artifact_visibility", { id: created.id, visibility: "team" });
    assert.equal(opened.visibility, "team");

    const teamList = await agent.data("list_artifacts", { visibility: "team" });
    assert.ok(teamList.items.some((item: { id: string; visibility: string }) => item.id === created.id && item.visibility === "team"));

    const detail = await agent.data("read_artifact", { id: created.id });
    assert.equal(detail.visibility, "team");

    await agent.data("delete_artifact", { id: created.id, confirm: true });
  });

  it("update_artifact 可修改标题、描述、标签、项目与可见范围，不生成新版本", async () => {
    const created = await agent.data("publish_artifact", {
      path: "site/index.html",
      title: "MCP 原标题",
      description: "MCP 原描述",
      tags: ["draft", "报告"],
      project: "旧空间",
    });

    // 空参数与互斥参数报错
    assert.equal((await agent.call("update_artifact", { id: created.id })).isError, true);
    assert.equal((await agent.call("update_artifact", { id: created.id, tags: ["a"], addTags: ["b"] })).isError, true);

    const updated = await agent.data("update_artifact", {
      id: created.id,
      title: "MCP 新标题",
      description: "MCP 新描述",
      addTags: ["final"],
      removeTags: ["DRAFT"],
      project: "新空间",
      visibility: "team",
    });
    assert.equal(updated.title, "MCP 新标题");
    assert.equal(updated.description, "MCP 新描述");
    assert.deepEqual(updated.tags, ["报告", "final"]);
    assert.equal(updated.project, "新空间");
    assert.equal(updated.visibility, "team");

    // 确认未生成新版本
    const detail = await agent.data("read_artifact", { id: created.id });
    assert.equal(detail.version, 1);

    // 清空描述、标签并移出项目
    const cleared = await agent.data("update_artifact", { id: created.id, description: "", tags: [], project: "" });
    assert.equal(cleared.description, "");
    assert.deepEqual(cleared.tags, []);
    assert.equal(cleared.project, null);

    await agent.data("delete_artifact", { id: created.id, confirm: true });
  });
});
