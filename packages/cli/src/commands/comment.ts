/* 评论：查看一个工件下的评论，或者针对指定版本发表评论。 */

import type { Command } from "commander";
import type { ArtifactDetail, Comment } from "@artkeep/contract/types";
import { ArtkeepClient } from "../api.ts";
import { resolveAuth } from "../config.ts";
import { CliError } from "../errors.ts";
import { formatTime, indent, out, printJson } from "../output.ts";
import { JSON_FLAG, JSON_HELP, addConnectionOptions, overridesOf, settingsOf, wantsJson } from "../program.ts";
import { versionNumber } from "./get.ts";

interface CommentOptions {
  /** commander 已经把它转成数字了 */
  v?: number;
}

const authorName = (detail: ArtifactDetail, id: string): string => detail.authors[id]?.name ?? "已删除的成员";

/** 按写的先后排序（旧的在前），方便人和 Agent 从头读完修改意见 */
export function sortCommentsChronologically(comments: Comment[]): Comment[] {
  return comments
    .map((comment, index) => ({ comment, index }))
    .sort((a, b) => a.comment.createdAt - b.comment.createdAt || b.index - a.index)
    .map((item) => item.comment);
}

export function formatCommentJson(detail: ArtifactDetail, comment: Comment) {
  return {
    id: comment.id,
    versionNumber: comment.versionNumber,
    author: authorName(detail, comment.authorId),
    byAgent: comment.byAgent,
    createdAt: new Date(comment.createdAt).toISOString(),
    body: comment.body,
  };
}

export function addCommentCommand(program: Command): void {
  addConnectionOptions(
    program
      .command("comment")
      .argument("<id>", "工件 ID")
      .argument("[内容]", "评论内容。不写时列出这个工件下的评论；写了就发表评论")
      .description("查看或发表工件评论。发表评论时不写 -v 默认针对最新版本")
      .option("-v <版本号>", "指定版本号（发表时默认最新；查看时仅筛选该版本）", versionNumber)
      .option(JSON_FLAG, JSON_HELP),
  ).action(async (id: string, body: string | undefined, _options: unknown, command: Command) => {
    const options = settingsOf<CommentOptions>(command);
    const client = new ArtkeepClient(resolveAuth(overridesOf(command)));

    /* ---------- 查看评论 ---------- */
    if (body === undefined) {
      const detail = await client.get(id);
      const versions = detail.artifact.versions;
      const latestVersion = versions[versions.length - 1]?.number ?? 0;
      let list = sortCommentsChronologically(detail.comments);
      if (options.v !== undefined) list = list.filter((item) => item.versionNumber === options.v);

      if (wantsJson(command)) {
        printJson({
          id: detail.artifact.id,
          title: detail.artifact.title,
          latestVersion,
          comments: list.map((item) => formatCommentJson(detail, item)),
        });
        return;
      }

      if (list.length === 0) {
        out(options.v !== undefined ? `「${detail.artifact.title}」的 v${options.v} 还没有评论` : `「${detail.artifact.title}」还没有评论`);
        return;
      }

      out(`「${detail.artifact.title}」的评论（共 ${list.length} 条）`);
      for (const item of list) {
        const who = authorName(detail, item.authorId) + (item.byAgent ? "（Agent）" : "");
        out(`  v${item.versionNumber} · ${who} · ${formatTime(item.createdAt)}`);
        out(indent(indent(item.body)));
      }
      return;
    }

    /* ---------- 发表评论 ---------- */
    const trimmed = body.trim();
    if (!trimmed) throw new CliError("评论内容不能为空", "empty_comment");
    let targetVersion = options.v;
    if (targetVersion === undefined) {
      const detail = await client.get(id);
      targetVersion = detail.artifact.versions[detail.artifact.versions.length - 1]?.number;
    }
    if (targetVersion === undefined) throw new CliError("这个工件还没有版本，没法评论", "no_version");
    const comment = await client.addComment(id, trimmed, targetVersion);

    if (wantsJson(command)) {
      printJson({
        id: comment.id,
        versionNumber: comment.versionNumber,
        byAgent: comment.byAgent,
        createdAt: new Date(comment.createdAt).toISOString(),
        body: comment.body,
      });
      return;
    }

    out(`已在 v${comment.versionNumber} 发表评论`);
  });
}
