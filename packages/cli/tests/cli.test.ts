/* 命令行对着一个真实的服务端进程跑：登录、发布、追加版本、列出、读取、下载、分享、撤回、删除。 */

import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startSite, writeFixtures, type RunResult, type Site } from "./harness.ts";

/** 去掉环境变量里的凭证，逼命令行走登录流程 */
const NO_LOGIN = { ARTKEEP_SERVER: undefined, ARTKEEP_TOKEN: undefined };
const USER_CODE = /[A-Z0-9]{4}-[A-Z0-9]{4}/;

/** 成功退出的输出按 JSON 解析；没成功时把错误输出带进断言信息 */
function json<T = Record<string, any>>(result: RunResult): T {
  assert.equal(result.code, 0, result.stderr);
  return JSON.parse(result.stdout) as T;
}

const read = (file: string): string => fs.readFileSync(file, "utf8");

/** 一个目录里的全部文件，相对路径，排好序 */
function listFiles(dir: string, prefix = ""): string[] {
  const found: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) found.push(...listFiles(path.join(dir, entry.name), rel));
    else found.push(rel);
  }
  return found.sort();
}

const DAY = 86_400_000;

describe("命令行", () => {
  let site: Site;
  let fixtures: string;
  /** 本机保存凭证的文件 */
  let configFile: string;
  /** 「季度报告」的 ID，后面几个测试都要用 */
  let reportId: string;
  /** 建过的分享链接的凭证，撤回时逐条核对 */
  let shares: string[] = [];

  before(async () => {
    site = await startSite();
    fixtures = writeFixtures(site.dir);
    configFile = path.join(site.dir, "home", ".artkeep");
  });

  after(async () => {
    await site.close();
  });

  /* ---------- 登录 ---------- */

  it("没有凭证时提示先登录，退出码是 1", async () => {
    const result = await site.cli(["list"], NO_LOGIN);
    assert.equal(result.code, 1);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /还没有登录/);
  });

  it("密钥不对时说清楚是密钥的问题，不保存凭证", async () => {
    const result = await site.cli(["login", "--server", site.base, "--token", "artkeep_ak_wrong"], NO_LOGIN);
    assert.equal(result.code, 1);
    assert.match(result.stderr, /密钥没有效/);
    assert.equal(fs.existsSync(configFile), false);
  });

  it("用密钥登录：先确认密钥是谁的，再把凭证存到配置文件", async () => {
    const result = await site.cli(["login", "--server", site.base, "--token", site.key], NO_LOGIN);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /已登录：王小明（wangxm）/);
    assert.ok(!result.stdout.includes(site.key), "提示里不出现密钥明文");

    const saved = JSON.parse(read(configFile));
    assert.equal(saved.server, site.base);
    assert.equal(saved.token, site.key);
    // 密钥的开头几位由服务端给：固定前缀加 6 位，末尾带省略号
    assert.equal(saved.keyPrefix, `${site.key.slice(0, 17)}…`);    // 只存认人用的三项
    assert.deepEqual(Object.keys(saved.user).sort(), ["handle", "id", "name"]);
    assert.equal(saved.user.handle, "wangxm");

    // 存了凭证之后，不带参数也能用
    const who = await site.cli(["whoami"], NO_LOGIN);
    assert.equal(who.code, 0, who.stderr);
    assert.match(who.stdout, /王小明（wangxm）/);
    assert.match(who.stdout, /管理员/);
  });

  it("环境变量里的服务端地址和密钥也认；命令行上写的优先", async () => {
    const fromEnv = json(await site.cli(["whoami", "--json"], NO_LOGIN));
    assert.equal(fromEnv.server, site.base);
    assert.equal(fromEnv.user.handle, "wangxm");
    assert.equal(fromEnv.key.prefix, `${site.key.slice(0, 17)}…`);

    const overridden = await site.cli(["whoami", "--token", "artkeep_ak_wrong"]);
    assert.equal(overridden.code, 1);
    assert.match(overridden.stderr, /密钥没有效/);
  });

  it("设备码登录：在网页上同意之后拿到一把新的密钥", async () => {
    fs.rmSync(configFile, { force: true });
    const login = site.startCli(["login", "--server", site.base, "--name", "测试用的机器"], NO_LOGIN);
    const code = await login.waitFor(USER_CODE);
    assert.ok(login.stdout().includes(`${site.base}/device?code=${code}`), "给出了授权页的地址");

    // 用户在网页上核对登录码之后点「同意」
    const decided = await fetch(`${site.base}/api/auth/device/${code}/approve`, {
      method: "POST",
      headers: { Origin: site.base, "Content-Type": "application/json", Cookie: site.cookie },
      body: "{}",
    });
    assert.equal(decided.status, 200, await decided.text());

    const result = await login.done;
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /已登录：王小明（wangxm）/);

    const saved = JSON.parse(read(configFile));
    assert.notEqual(saved.token, site.key, "拿到的是一把新密钥");
    assert.ok(!result.stdout.includes(saved.token), "提示里不出现密钥明文");
    // 这把密钥登记在密钥列表里，名字是发起登录时报的那个
    const keys = (await (await site.api("GET", "/admin/api-keys")).json()) as { name: string }[];
    assert.ok(keys.some((item) => item.name === "测试用的机器"));
    // 它能发布：后面「季度报告」就用登录保存的凭证发
    const used = await site.cli(["whoami", "--json"], NO_LOGIN);
    assert.equal(json(used).key.name, "测试用的机器");
  });

  it("设备码登录：网页上拒绝时登录不成功，也不保存凭证", async () => {
    fs.rmSync(configFile, { force: true });
    const login = site.startCli(["login", "--server", site.base], NO_LOGIN);
    const code = await login.waitFor(USER_CODE);
    const denied = await fetch(`${site.base}/api/auth/device/${code}/deny`, {
      method: "POST",
      headers: { Origin: site.base, "Content-Type": "application/json", Cookie: site.cookie },
      body: "{}",
    });
    assert.equal(denied.status, 200);

    const result = await login.done;
    assert.equal(result.code, 1);
    assert.match(result.stderr, /拒绝/);
    assert.equal(fs.existsSync(configFile), false);
  });

  /* ---------- 发布 ---------- */

  it("发布目录：文件按相对路径保留，.env 不上传，返回网页链接", async () => {
    const result = json(
      await site.cli(["publish", fixtures, "--title", "季度报告", "--description", "第一季度的收入", "--tag", "财务", "--tag", "2026", "--json"]),
    );
    assert.equal(result.title, "季度报告");
    assert.equal(result.version, 1);
    assert.equal(result.mainPath, "assets/notes.md");
    assert.deepEqual(result.files, [".env.example", "assets/notes.md", "data.csv", "index.html", "logo.bin"]);
    assert.equal(result.fileCount, 5);
    assert.equal(result.url, `${site.base}/a/${result.id}`);
    reportId = result.id;

    // 标签、描述、来源都记下了
    const detail = (await (await site.api("GET", `/artifacts/${reportId}`)).json()) as Record<string, any>;
    assert.equal(detail.artifact.description, "第一季度的收入");
    assert.deepEqual(detail.artifact.tags, ["财务", "2026"]);
    assert.equal(detail.artifact.versions[0].source, "cli");
  });

  it("不写标题就用文件名；在 git 仓库里就用仓库的目录名当项目名", async () => {
    const repo = path.join(site.dir, "my-repo");
    fs.mkdirSync(path.join(repo, ".git"), { recursive: true });
    fs.writeFileSync(path.join(repo, "报告.md"), "# 报告\n\n这是通过命令行发布的。\n");

    const result = json(await site.cli(["publish", path.join(repo, "报告.md"), "--json"]));
    assert.equal(result.title, "报告");
    assert.equal(result.fileCount, 1);
    const detail = (await (await site.api("GET", `/artifacts/${result.id}`)).json()) as Record<string, any>;
    assert.equal(detail.projectName, "my-repo");
  });

  it("给人看的提示里有链接、版本和文件", async () => {
    const result = await site.cli(["publish", path.join(fixtures, "data.csv"), "--title", "数据表"]);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /已经发布「数据表」/);
    assert.match(result.stdout, new RegExp(`${site.base}/a/[a-z0-9]{6}`));
    assert.match(result.stdout, /v1，1 个文件/);
  });

  it("第一个参数是工件 ID 时追加版本：链接不变，旧版本还能读", async () => {
    fs.writeFileSync(path.join(fixtures, "data.csv"), "月份,收入\n1月,100\n2月,112\n3月,125\n");
    const result = json(await site.cli(["publish", reportId, fixtures, "--message", "补上三月的收入", "--json"]));
    assert.equal(result.id, reportId);
    assert.equal(result.version, 2);
    assert.equal(result.url, `${site.base}/a/${reportId}`);

    const old = await site.cli(["get", reportId, "-v", "1", "--path", "data.csv"]);
    assert.equal(old.code, 0, old.stderr);
    assert.equal(old.stdout, "月份,收入\n1月,100\n2月,112\n");
    const latest = await site.cli(["get", reportId, "--path", "data.csv"]);
    assert.ok(latest.stdout.includes("3月,125"));
  });

  it("追加给的工件不存在时说清楚；磁盘上真有同名目录时按路径处理，不当成工件 ID", async () => {
    const missing = await site.cli(["publish", "zzzzzz", path.join(fixtures, "index.html")]);
    assert.equal(missing.code, 1);
    assert.match(missing.stderr, /工件不存在/);

    const dir = path.join(site.dir, "readme");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "a.txt"), "甲");
    fs.writeFileSync(path.join(dir, "b.txt"), "乙");
    const result = json(await site.cli(["publish", dir, "--json"]));
    assert.equal(result.title, "readme");
    assert.equal(result.fileCount, 2);
  });

  /* ---------- 列出 ---------- */

  it("列出工件；可以按关键词、标签、类型、项目筛", async () => {
    const titles = (result: Record<string, any>) => result.items.map((item: { title: string }) => item.title);

    // 创建的顺序是 季度报告、报告、数据表、readme
    const created = json(await site.cli(["list", "--sort", "created", "--json"]));
    assert.equal(created.total, 4);
    assert.deepEqual(titles(created), ["readme", "数据表", "报告", "季度报告"]);
    assert.equal(created.items[3].id, reportId);
    assert.equal(created.items[3].latestVersion, 2);

    assert.deepEqual(titles(json(await site.cli(["list", "--tag", "财务", "--json"]))), ["季度报告"]);
    assert.deepEqual(titles(json(await site.cli(["list", "--q", "数据", "--json"]))), ["数据表"]);
    assert.deepEqual(titles(json(await site.cli(["list", "--kind", "csv", "--json"]))), ["数据表"]);
    assert.deepEqual(titles(json(await site.cli(["list", "--project", "my-repo", "--json"]))), ["报告"]);
    // 按标题排时中文按拼音排在英文前面
    assert.deepEqual(titles(json(await site.cli(["list", "--limit", "2", "--sort", "title", "--json"]))), ["报告", "季度报告"]);
  });

  it("表格输出：数量、表头、创建者；筛不出东西时直说", async () => {
    const result = await site.cli(["list", "--q", "季度"]);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /共 1 个工件/);
    assert.match(result.stdout, /ID\s+标题\s+可见\s+版本\s+文件\s+大小\s+创建者\s+更新时间\s+分享/);
    assert.match(result.stdout, /季度报告\s+私密\s+v2\s+5\s+/);
    assert.match(result.stdout, /王小明/);

    const none = await site.cli(["list", "--tag", "不存在的标签"]);
    assert.equal(none.stdout.trim(), "没有找到工件");
  });

  it("筛选用词写错了就报错，并说清楚该怎么写", async () => {
    const project = await site.cli(["list", "--project", "没有这个项目"]);
    assert.equal(project.code, 1);
    assert.match(project.stderr, /找不到项目「没有这个项目」。现有的项目：my-repo/);

    const range = await site.cli(["list", "--range", "year"]);
    assert.equal(range.code, 1);
    assert.match(range.stderr, /--range 只能是/);
  });

  /* ---------- 读取 ---------- */

  it("查看工件：标题、标签、版本历史、文件清单", async () => {
    const result = await site.cli(["get", reportId]);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /「季度报告」/);
    assert.match(result.stdout, /第一季度的收入/);
    assert.match(result.stdout, /#财务\s+#2026/);
    assert.match(result.stdout, /未归入项目/);
    assert.match(result.stdout, /v1\s+[\d-]+ [\d:]+\s+王小明\s+CLI\s+首次发布/);
    assert.match(result.stdout, /v2\s+[\d-]+ [\d:]+\s+王小明\s+CLI\s+补上三月的收入/);
    assert.match(result.stdout, /assets\/notes\.md（主文件）/);
    assert.match(result.stdout, /data\.csv\s+\d+ B\s+csv/);
  });

  it("--json 的工件信息里带着名字和链接", async () => {
    const result = json(await site.cli(["get", reportId, "--json"]));
    assert.equal(result.title, "季度报告");
    assert.equal(result.creator, "王小明");
    assert.equal(result.url, `${site.base}/a/${reportId}`);
    assert.deepEqual(
      result.versions.map((version: Record<string, any>) => [version.number, version.author, version.message]),
      [
        [1, "王小明", "首次发布"],
        [2, "王小明", "补上三月的收入"],
      ],
    );
    assert.equal(result.files.length, 5);
    assert.equal(result.commentCount, 0);
  });

  it("按路径取文件：完整路径、文件名、反斜杠都行", async () => {
    const notes = "# 备注\n\n数据来自财务系统。\n";
    for (const path_ of ["assets/notes.md", "notes.md", "assets\\notes.md", "./assets/notes.md"]) {
      const result = await site.cli(["get", reportId, "--path", path_]);
      assert.equal(result.code, 0, `${path_}：${result.stderr}`);
      assert.equal(result.stdout, notes, path_);
    }
  });

  it("二进制文件提示下载，网页文件当文字输出", async () => {
    const binary = await site.cli(["get", reportId, "--path", "logo.bin"]);
    assert.equal(binary.code, 1);
    assert.match(binary.stderr, /logo\.bin.*没法当成文字打印.*--out/);

    const html = await site.cli(["get", reportId, "--path", "index.html"]);
    assert.equal(html.code, 0, html.stderr);
    assert.match(html.stdout, /<h1>季度报告<\/h1>/);
  });

  it("下载：单个文件、整个版本、旧版本", async () => {
    const out = path.join(site.dir, "out");
    const one = await site.cli(["get", reportId, "--path", "assets/notes.md", "--out", path.join(out, "notes.md")]);
    assert.equal(one.code, 0, one.stderr);
    assert.equal(read(path.join(out, "notes.md")), "# 备注\n\n数据来自财务系统。\n");

    const all = await site.cli(["get", reportId, "--out", path.join(out, "v2")]);
    assert.equal(all.code, 0, all.stderr);
    assert.deepEqual(listFiles(path.join(out, "v2")), [".env.example", "assets/notes.md", "data.csv", "index.html", "logo.bin"]);
    assert.equal(read(path.join(out, "v2", "data.csv")), "月份,收入\n1月,100\n2月,112\n3月,125\n");

    const old = await site.cli(["get", reportId, "-v", "1", "--out", path.join(out, "v1")]);
    assert.equal(old.code, 0, old.stderr);
    assert.equal(read(path.join(out, "v1", "data.csv")), "月份,收入\n1月,100\n2月,112\n");

    const oneJson = json(await site.cli(["get", reportId, "--path", "assets/notes.md", "--out", path.join(out, "notes-json.md"), "--json"]));
    assert.equal(oneJson.id, reportId);
    assert.equal(oneJson.version, 2);
    assert.equal(oneJson.path, "assets/notes.md");
    assert.equal(oneJson.out, path.join(out, "notes-json.md"));
    assert.equal(read(oneJson.out), "# 备注\n\n数据来自财务系统。\n");

    const allJson = json(await site.cli(["get", reportId, "--out", path.join(out, "v2-json"), "--json"]));
    assert.equal(allJson.id, reportId);
    assert.equal(allJson.version, 2);
    assert.equal(allJson.fileCount, 5);
    assert.equal(allJson.out, path.join(out, "v2-json"));

    const textJson = json(await site.cli(["get", reportId, "--path", "assets/notes.md", "--json"]));
    assert.equal(textJson.path, "assets/notes.md");
    assert.equal(textJson.content, "# 备注\n\n数据来自财务系统。\n");
  });

  it("工件、版本、文件不存在时各说各的原因；路径里不能有 ..", async () => {
    const missingArtifact = await site.cli(["get", "zzzzzz"]);
    assert.equal(missingArtifact.code, 1);
    assert.match(missingArtifact.stderr, /工件不存在/);

    const missingVersion = await site.cli(["get", reportId, "-v", "9"]);
    assert.equal(missingVersion.code, 1);
    assert.match(missingVersion.stderr, /没有 v9，现在的版本是 v1 到 v2/);

    const missingFile = await site.cli(["get", reportId, "--path", "nope.txt"]);
    assert.equal(missingFile.code, 1);
    assert.match(missingFile.stderr, /v2 里没有「nope.txt」/);

    const traversal = await site.cli(["get", reportId, "--path", "../secret"]);
    assert.equal(traversal.code, 1);
    assert.match(traversal.stderr, /文件路径不合法/);

    const badVersion = await site.cli(["get", reportId, "-v", "x"]);
    assert.equal(badVersion.code, 1);
    assert.match(badVersion.stderr, /版本号是从 1 开始的整数/);
  });

  /* ---------- 打开 ---------- */

  it("open 给出网页地址；版本和文件先核对过", async () => {
    const latest = json(await site.cli(["open", reportId, "--json"]));
    assert.equal(latest.url, `${site.base}/a/${reportId}`);
    const pinned = json(await site.cli(["open", reportId, "-v", "1", "--path", "index.html", "--json"]));
    assert.equal(pinned.url, `${site.base}/a/${reportId}?v=1&f=index.html`);
    const missing = await site.cli(["open", reportId, "--path", "nope.txt", "--json"]);
    assert.equal(missing.code, 1);
  });

  /* ---------- 分享 ---------- */

  /** 不登录打开一条分享链接 */
  const openShare = (token: string, body: Record<string, unknown> = {}) =>
    fetch(`${site.base}/api/shared/${token}/access`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  it("创建分享链接：拿到链接的人不登录就能看；可以设有效期、口令，也能只让在线看", async () => {
    const plain = json(await site.cli(["share", reportId, "--days", "7", "--json"]));
    assert.equal(plain.url, `${site.base}/s/${plain.token}`);
    assert.equal(plain.hasPassphrase, false);
    assert.ok(plain.expiresAt > Date.now() + 6 * DAY && plain.expiresAt < Date.now() + 8 * DAY);

    const opened = await openShare(plain.token);
    assert.equal(opened.status, 200);
    const shared = (await opened.json()) as Record<string, any>;
    assert.equal(shared.artifact.versions[0].number, 2, "分享页始终是最新版本");
    assert.equal(shared.allowDownload, true);

    const locked = json(await site.cli(["share", reportId, "--passphrase", "abc123", "--no-download", "--json"]));
    assert.equal(locked.hasPassphrase, true);
    assert.equal(locked.allowDownload, false);
    assert.equal((await openShare(locked.token)).status, 403);
    const unlocked = await openShare(locked.token, { passphrase: "abc123" });
    assert.equal(unlocked.status, 200);
    const body = (await unlocked.json()) as Record<string, any>;
    assert.equal(body.allowDownload, false);
    shares.push(plain.token, locked.token);

    // 给人看的输出里有标题、链接和有效期
    const shown = await site.cli(["share", reportId, "--days", "7"]);
    assert.equal(shown.code, 0, shown.stderr);
    assert.match(shown.stdout, /「季度报告」的分享链接建好了/);
    assert.match(shown.stdout, new RegExp(`${site.base}/s/[A-Za-z0-9]+`));
    assert.match(shown.stdout, /失效/);
    shares.push((shown.stdout.match(/\/s\/([A-Za-z0-9]+)/) ?? [])[1]);
    const forever = await site.cli(["share", reportId]);
    assert.match(forever.stdout, /长期有效/);
    shares.push((forever.stdout.match(/\/s\/([A-Za-z0-9]+)/) ?? [])[1]);
    assert.ok(shares.every((token) => typeof token === "string"), "四条链接的凭证都记下了");
  });

  it("撤回分享：不指定就撤回所有还有效的，撤回后立刻打不开", async () => {
    const before = json(await site.cli(["list", "--q", "季度", "--json"]));
    assert.equal(before.items[0].activeShareCount, 4);

    const revoked = await site.cli(["unshare", reportId]);
    assert.equal(revoked.code, 0, revoked.stderr);
    assert.match(revoked.stdout, /已经撤回 4 条分享链接/);
    for (const token of shares) assert.equal((await openShare(token)).status, 410, token);

    const again = await site.cli(["unshare", reportId]);
    assert.equal(again.code, 0, again.stderr);
    assert.match(again.stdout, /现在没有有效的分享链接/);
  });

  it("只撤回一条：给分享 ID，或者直接贴链接", async () => {
    const first = json(await site.cli(["share", reportId, "--json"]));
    const second = json(await site.cli(["share", reportId, "--json"]));
    shares = [first.token];

    const byLink = await site.cli(["unshare", reportId, "--share", second.url]);
    assert.equal(byLink.code, 0, byLink.stderr);
    assert.match(byLink.stdout, /已经撤回 1 条分享链接/);
    assert.equal((await openShare(first.token)).status, 200);
    assert.equal((await openShare(second.token)).status, 410);

    const unknown = await site.cli(["unshare", reportId, "--share", "不存在"]);
    assert.equal(unknown.code, 1);
    assert.match(unknown.stderr, /没有这样一条分享链接/);
  });

  /* ---------- 可见范围 ---------- */

  it("publish --team/--private、visibility 切换与 list --visibility 筛选", async () => {
    const file = path.join(site.dir, "vis.md");
    fs.writeFileSync(file, "visibility test\n");

    const priv = json(await site.cli(["publish", file, "--title", "默认私密工件", "--json"]));
    assert.equal(priv.visibility, "private");

    const team = json(await site.cli(["publish", file, "--title", "直接团队开放", "--team", "--json"]));
    assert.equal(team.visibility, "team");

    const conflict = await site.cli(["publish", file, "--team", "--private"]);
    assert.equal(conflict.code, 1);
    assert.match(conflict.stderr, /不能同时使用/);

    const onlyTeam = json(await site.cli(["list", "--visibility", "team", "--json"]));
    assert.ok(onlyTeam.items.some((item: { id: string }) => item.id === team.id));
    assert.ok(!onlyTeam.items.some((item: { id: string }) => item.id === priv.id));

    const opened = json(await site.cli(["visibility", priv.id, "team", "--json"]));
    assert.equal(opened.visibility, "team");
    assert.equal(json(await site.cli(["get", priv.id, "--json"])).visibility, "team");

    const closed = await site.cli(["visibility", priv.id, "private"]);
    assert.equal(closed.code, 0, closed.stderr);
    assert.match(closed.stdout, /仅自己可见/);

    // 清理测试创建的两个临时工件
    await site.cli(["delete", priv.id, "--yes"]);
    await site.cli(["delete", team.id, "--yes"]);
  });

  /* ---------- 评论与基线锁 ---------- */

  it("comment 查看和发表评论，get --json 同时带上评论", async () => {
    const empty = await site.cli(["comment", reportId]);
    assert.equal(empty.code, 0, empty.stderr);
    assert.match(empty.stdout, /还没有评论/);

    const first = json(await site.cli(["comment", reportId, "口径改成按合同到期日", "--json"]));
    assert.equal(first.versionNumber, 2);
    assert.equal(first.byAgent, true);
    assert.equal(first.body, "口径改成按合同到期日");

    const second = await site.cli(["comment", reportId, "第一版留档说明", "-v", "1"]);
    assert.equal(second.code, 0, second.stderr);
    assert.match(second.stdout, /已在 v1 发表评论/);

    const listed = json(await site.cli(["comment", reportId, "--json"]));
    assert.equal(listed.id, reportId);
    assert.equal(listed.latestVersion, 2);
    assert.deepEqual(
      listed.comments.map((item: { versionNumber: number; body: string }) => [item.versionNumber, item.body]),
      [
        [2, "口径改成按合同到期日"],
        [1, "第一版留档说明"],
      ],
    );

    const onlyV1 = json(await site.cli(["comment", reportId, "-v", "1", "--json"]));
    assert.equal(onlyV1.comments.length, 1);
    assert.equal(onlyV1.comments[0].body, "第一版留档说明");

    const textList = await site.cli(["comment", reportId]);
    assert.equal(textList.code, 0, textList.stderr);
    assert.match(textList.stdout, /共 2 条/);
    assert.match(textList.stdout, /v2 · 王小明（Agent）/);
    assert.match(textList.stdout, /口径改成按合同到期日/);

    const detail = json(await site.cli(["get", reportId, "--json"]));
    assert.equal(detail.commentCount, 2);
    assert.equal(detail.comments.length, 2);
    assert.equal(detail.comments[0].body, "口径改成按合同到期日");
  });

  it("publish --baseline 基线落后时拒绝覆盖，匹配时正常追加", async () => {
    const file = path.join(site.dir, "baseline.txt");
    fs.writeFileSync(file, "v1\n");
    const created = json(await site.cli(["publish", file, "--title", "基线测试", "--json"]));
    assert.equal(created.version, 1);

    fs.writeFileSync(file, "v2\n");
    const v2 = json(await site.cli(["publish", created.id, file, "--baseline", "1", "--message", "第二版", "--json"]));
    assert.equal(v2.version, 2);

    fs.writeFileSync(file, "v3-stale\n");
    const stale = await site.cli(["publish", created.id, file, "--baseline", "1", "--message", "过期基线"]);
    assert.equal(stale.code, 1);
    assert.match(stale.stderr, /v2/);

    const v3 = json(await site.cli(["publish", created.id, file, "--baseline", "2", "--message", "第三版", "--json"]));
    assert.equal(v3.version, 3);

    await site.cli(["delete", created.id, "--yes"]);
  });

  it("update 可修改标题、描述、标签、项目与可见范围，并校验互斥和空参数", async () => {
    const file = path.join(site.dir, "update-target.txt");
    fs.writeFileSync(file, "hello\n");
    const created = json(
      await site.cli([
        "publish",
        file,
        "--title",
        "原始标题",
        "--description",
        "原始描述",
        "--tag",
        "草稿",
        "--tag",
        "周报",
        "--project",
        "旧项目",
        "--json",
      ]),
    );

    // 无参数报错
    const empty = await site.cli(["update", created.id]);
    assert.equal(empty.code, 1);
    assert.match(empty.stderr, /至少指定一项/);

    // 互斥参数报错
    assert.equal((await site.cli(["update", created.id, "--team", "--private"])).code, 1);
    assert.equal((await site.cli(["update", created.id, "--description", "a", "--clear-description"])).code, 1);
    assert.equal((await site.cli(["update", created.id, "--project", "a", "--clear-project"])).code, 1);
    assert.equal((await site.cli(["update", created.id, "--tag", "a", "--add-tag", "b"])).code, 1);
    assert.equal((await site.cli(["update", created.id, "--clear-tags", "--remove-tag", "a"])).code, 1);

    // 增删标签 + 改标题/描述/项目/可见范围
    const updated = json(
      await site.cli([
        "update",
        created.id,
        "--title",
        "定稿标题",
        "--description",
        "定稿描述",
        "--add-tag",
        "已确认",
        "--remove-tag",
        "草稿",
        "--project",
        "新项目",
        "--team",
        "--json",
      ]),
    );
    assert.equal(updated.id, created.id);
    assert.equal(updated.title, "定稿标题");
    assert.equal(updated.description, "定稿描述");
    assert.deepEqual(updated.tags, ["周报", "已确认"]);
    assert.equal(updated.project, "新项目");
    assert.equal(updated.visibility, "team");
    assert.equal(updated.url, `${site.base}/a/${created.id}`);

    // 全量替换标签 + 人类可读输出
    const replaced = await site.cli(["update", created.id, "--tag", "归档", "--private"]);
    assert.equal(replaced.code, 0, replaced.stderr);
    assert.match(replaced.stdout, /已更新「定稿标题」/);
    assert.match(replaced.stdout, /#归档/);
    assert.match(replaced.stdout, /仅自己可见/);

    // 清空描述、标签、移出项目
    const cleared = json(await site.cli(["update", created.id, "--clear-description", "--clear-tags", "--clear-project", "--json"]));
    assert.equal(cleared.description, "");
    assert.deepEqual(cleared.tags, []);
    assert.equal(cleared.project, null);

    await site.cli(["delete", created.id, "--yes"]);
  });

  /* ---------- 删除 ---------- */

  it("删除前要确认：不是终端又没写 --yes 就拒绝，工件还在", async () => {
    const refused = await site.cli(["delete", reportId]);
    assert.equal(refused.code, 1);
    assert.match(refused.stderr, /--yes/);
    assert.equal((await site.api("GET", `/artifacts/${reportId}`)).status, 200);
  });

  it("加了 --yes 才删：工件和它的分享链接一并没了", async () => {
    const result = await site.cli(["delete", reportId, "--yes"]);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /已经删除「季度报告」/);
    assert.equal((await site.api("GET", `/artifacts/${reportId}`)).status, 404);
    assert.equal((await openShare(shares[0])).status, 404);

    const gone = await site.cli(["get", reportId]);
    assert.equal(gone.code, 1);
    assert.match(gone.stderr, /工件不存在/);
  });

  it("delete 支持子命令连接参数和 --json", async () => {
    const note = path.join(site.dir, "to-delete.txt");
    fs.writeFileSync(note, "bye\n");
    const created = json(await site.cli(["publish", note, "--title", "待删测试", "--json"]));
    const deleted = json(
      await site.cli(["delete", created.id, "--server", site.base, "--token", site.key, "--yes", "--json"], NO_LOGIN),
    );
    assert.deepEqual(deleted, { ok: true, id: created.id, title: "待删测试" });
    assert.equal((await site.api("GET", `/artifacts/${created.id}`)).status, 404);
  });

  it("退出登录删掉本机的凭证，也支持 --json", async () => {
    const login = await site.cli(["login", "--server", site.base, "--token", site.key], NO_LOGIN);
    assert.equal(login.code, 0, login.stderr);
    assert.ok(fs.existsSync(configFile));
    const result = json(await site.cli(["logout", "--json"], NO_LOGIN));
    assert.deepEqual(result, { ok: true, removed: true, envTokenSet: false });
    assert.equal(fs.existsSync(configFile), false);
  });
});
