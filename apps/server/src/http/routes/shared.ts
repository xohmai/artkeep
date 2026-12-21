/* 公开分享的接口：不登录，凭链接里的令牌（和口令）打开。 */

import { Hono, type Context } from "hono";
import { ApiError, PASSPHRASE_HEADER } from "@artkeep/contract";
import { createSharedPreviewToken } from "../../core/preview.ts";
import { openSharedArchive, openSharedFile, visitShare, type ShareAccess } from "../../core/shares.ts";
import { optionalString } from "../../lib/validate.ts";
import { archiveResponse } from "../archive.ts";
import { fileResponse } from "../content.ts";
import { readJsonBody } from "../request.ts";
import type { AppEnv } from "../request.ts";

export function sharedRoutes(): Hono<AppEnv> {
  const api = new Hono<AppEnv>();

  /** 打开分享页。记一次访问，返回最新版本和一个取内容用的凭证 */
  api.post("/shared/:token/access", async (c) => {
    const ctx = c.get("ctx");
    const token = c.req.param("token");
    const ip = c.get("clientIp");
    const body = await readJsonBody(c);
    const access: ShareAccess = {
      passphrase: optionalString(body.passphrase, "口令") ?? null,
      accessKey: optionalString(body.accessKey, "取内容凭证") ?? null,
    };
    return c.json(await visitShare(ctx, token, access, ip));
  });

  /** 取分享页上的文件内容。口令放在请求头里，或者带上之前发过的凭证 */
  api.get("/shared/:token/files/:fileId/content", async (c) => {
    const ctx = c.get("ctx");
    const token = c.req.param("token");
    const access: ShareAccess = {
      passphrase: c.req.header(PASSPHRASE_HEADER) ?? null,
      accessKey: c.req.query("k") ?? null,
    };
    const { file, share } = await openSharedFile(ctx, token, access, c.get("clientIp"), c.req.param("fileId"));
    const download = c.req.query("download") === "1";
    if (download && !share.allowDownload) throw new ApiError(403, "这条链接只能在线查看，不能下载", "forbidden");
    return fileResponse(ctx, file, { download, shared: true }, c.req.raw);
  });

  /** 打包下载分享页最新版本的全部文件（支持 HEAD 预检） */
  const handleSharedArchive = async (c: Context<AppEnv>, token: string, head: boolean) => {
    const ctx = c.get("ctx");
    const access: ShareAccess = {
      passphrase: c.req.header(PASSPHRASE_HEADER) ?? null,
      accessKey: c.req.query("k") ?? null,
    };
    const target = await openSharedArchive(ctx, token, access, c.get("clientIp"));
    return archiveResponse(ctx, target, { head }, c.req.raw);
  };
  api.on("HEAD", "/shared/:token/archive", (c) => handleSharedArchive(c, c.req.param("token"), true));
  api.get("/shared/:token/archive", (c) => handleSharedArchive(c, c.req.param("token"), false));

  /** 分享页 HTML 预览用的短时签名凭证 */
  api.get("/shared/:token/preview-token", async (c) => {
    const ctx = c.get("ctx");
    const token = c.req.param("token");
    const access: ShareAccess = {
      passphrase: c.req.header(PASSPHRASE_HEADER) ?? null,
      accessKey: c.req.query("k") ?? null,
    };
    return c.json(await createSharedPreviewToken(ctx, token, access, c.get("clientIp")));
  });

  return api;
}
