/* 列出工件：按关键词、标签、项目、类型和时间筛选。 */

import type { Command } from "commander";
import { InvalidArgumentError } from "commander";
import { KIND_EXTS, VISIBILITIES, formatBytes } from "@artkeep/contract";
import type { ArtifactSummary, TimeRange, Visibility } from "@artkeep/contract/types";
import { ArtkeepClient } from "../api.ts";
import { listArtifacts, resolveProjectId } from "../artifacts.ts";
import { resolveAuth } from "../config.ts";
import { JSON_FLAG, JSON_HELP, addConnectionOptions, collect, overridesOf, settingsOf, wantsJson } from "../program.ts";
import { clip, formatTime, out, printJson, renderTable } from "../output.ts";

const RANGES = ["day", "week", "month", "all"] as const;
const SORTS = ["updated", "created", "title"] as const;
const RANGE_LABEL: Record<(typeof RANGES)[number], string> = { day: "一天内", week: "一周内", month: "一个月内", all: "全部" };

/** 正整数。写错了直接告诉用户，不用等到服务端拒绝 */
function whole(value: string): number {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0) throw new InvalidArgumentError("要写 0 或正整数");
  return number;
}

interface ListOptions {
  q?: string;
  tag?: string[];
  project?: string;
  kind?: string[];
  visibility?: Visibility;
  all?: boolean;
  range: (typeof RANGES)[number];
  sort: (typeof SORTS)[number];
  /** commander 已经把它们转成数字了 */
  limit: number;
  offset: number;
}

export function addListCommand(program: Command): void {
  addConnectionOptions(
    program
      .command("list")
      .description("列出工件，新的在前")
      .option("--q <关键词>", "搜标题、描述和标签")
      .option("--tag <标签>", "只看带这个标签的工件，可以重复", collect, [])
      .option("--project <项目>", "只看某个项目（项目名或 ID）。写 none 只看没归入项目的")
      .option("--kind <类型>", `只看主文件是某种类型的工件，可以重复：${Object.keys(KIND_EXTS).join("、")}`, collect, [])
      .option("--visibility <范围>", "按可见范围筛选：private（仅自己可见）、team（团队可见）")
      .option("--all", "管理员查看全部成员的工件（包含其他成员的私密工件）")
      .option("--range <范围>", "只看最近更新的：day、week、month、all", "all")
      .option("--sort <排序>", "按什么排：updated（更新时间）、created（创建时间）、title（标题）", "updated")
      .option("--limit <数量>", "最多列出多少个，最多 100", whole, 30)
      .option("--offset <位置>", "从第几个开始，翻页用", whole, 0)
      .option(JSON_FLAG, JSON_HELP),
  ).action(async (_options: unknown, command: Command) => {
    const options = settingsOf<ListOptions>(command);
    if (options.visibility && !(VISIBILITIES as readonly string[]).includes(options.visibility)) {
      throw new InvalidArgumentError(`--visibility 只能是 ${VISIBILITIES.join("、")}`);
    }
    if (!RANGES.includes(options.range)) {
      throw new InvalidArgumentError(`--range 只能是 ${RANGES.join("、")}`);
    }
    if (!SORTS.includes(options.sort)) {
      throw new InvalidArgumentError(`--sort 只能是 ${SORTS.join("、")}`);
    }
    const auth = resolveAuth(overridesOf(command));
    const client = new ArtkeepClient(auth);

    let projectId: string | undefined;
    if (options.project?.trim()) {
      projectId = options.project.trim().toLowerCase() === "none" ? "none" : await resolveProjectId(client, options.project);
    }

    const limit = Math.min(options.limit, 100);
    const offset = options.offset;
    const result = await listArtifacts(
      client,
      {
        q: options.q,
        projectId,
        kinds: options.kind,
        visibility: options.visibility,
        includeAll: options.all || undefined,
        range: options.range as TimeRange,
        sort: options.sort,
        limit,
        offset,
      },
      options.tag,
    );

    if (wantsJson(command)) {
      printJson({ total: result.total, offset, items: result.items });
      return;
    }
    if (result.items.length === 0) {
      out("没有找到工件");
      return;
    }

    const total = result.total;
    const range = options.range === "all" ? "" : `，${RANGE_LABEL[options.range]}更新`;
    out(
      total > result.items.length
        ? `共 ${total} 个工件${range}，现在显示第 ${offset + 1} 到 ${offset + result.items.length} 个（--offset 翻页）`
        : `共 ${total} 个工件${range}`,
    );
    out("");
    out(
      renderTable(
        [
          { title: "ID" },
          { title: "标题" },
          { title: "可见" },
          { title: "版本", align: "right" },
          { title: "文件", align: "right" },
          { title: "大小", align: "right" },
          { title: "创建者" },
          { title: "更新时间" },
          { title: "分享", align: "right" },
        ],
        result.items.map((item: ArtifactSummary) => [
          item.id,
          clip(item.title, 36),
          item.visibility === "team" ? "团队" : "私密",
          `v${item.latestVersion}`,
          String(item.fileCount),
          formatBytes(item.size),
          clip(item.creatorName, 12),
          formatTime(item.updatedAt),
          item.activeShareCount > 0 ? String(item.activeShareCount) : "",
        ]),
      ),
    );
  });
}
