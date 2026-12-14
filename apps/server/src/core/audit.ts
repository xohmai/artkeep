/* 操作记录：谁在何时做了什么。每个改动数据的操作完成后都调一次。 */

import type { AuditAction } from "@artkeep/contract/types";
import { randomId } from "@artkeep/contract";
import { auditLog } from "../db/schema.ts";
import type { Executor } from "../db/index.ts";

export interface AuditInput {
  /** 系统动作时为 null */
  userId: string | null;
  action: AuditAction;
  artifactId?: string;
  title: string;
  detail: string;
}

export function recordAudit(db: Executor, at: number, entry: AuditInput): void {
  db.insert(auditLog)
    .values({
      id: `a-${randomId(10)}`,
      at,
      userId: entry.userId,
      action: entry.action,
      artifactId: entry.artifactId,
      title: entry.title,
      detail: entry.detail,
    })
    .run();
}
