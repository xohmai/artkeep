/* 操作记录的类型、分类和中文名：接口、筛选和列表渲染共用这一份。 */

import type { AuditAction, AuditCategory } from "./types.ts";

export const AUDIT_CATEGORIES: AuditCategory[] = ["publish", "delete", "share", "member", "key", "settings", "login"];

export const AUDIT_CATEGORY_LABEL: Record<AuditCategory, string> = {
  publish: "发布",
  delete: "删除",
  share: "分享",
  member: "成员",
  key: "API 密钥",
  settings: "设置",
  login: "登录",
};

/** 追加版本和编辑信息归到发布，撤回和可见范围变更归到分享 */
export function categoryOf(action: AuditAction): AuditCategory {
  if (action === "append" || action === "update") return "publish";
  if (action === "unshare" || action === "visibility") return "share";
  return action;
}
