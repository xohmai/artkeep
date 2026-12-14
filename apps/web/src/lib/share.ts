/* 分享链接的地址和状态。服务端只存口令的哈希，链接建好之后谁也读不回口令，所以这里不碰口令。 */

import type { ShareLink, ShareStatus } from "./types";

/** 分享页的地址。拿到的人不用登录就能打开 */
export function shareUrl(share: Pick<ShareLink, "token">): string {
  return `${window.location.origin}/s/${share.token}`;
}

/** 链接现在还算不算数 */
export function shareStatus(share: Pick<ShareLink, "expiresAt" | "revokedAt">, now: number = Date.now()): ShareStatus {
  if (share.revokedAt !== null) return "revoked";
  if (share.expiresAt !== null && share.expiresAt <= now) return "expired";
  return "active";
}
