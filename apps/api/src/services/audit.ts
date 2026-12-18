import type { UserRole } from '@kismet/shared';
import { auditLogs, type Database } from '@kismet/database';

export interface AuditEntry {
  actorId?: string | null;
  actorRole?: UserRole | null;
  action: string;
  entityType?: string;
  entityId?: string;
  ipHash?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown>;
}

/** Appends one row to the audit trail. Audit writes never throw into the caller's flow. */
export async function writeAudit(db: Database, entry: AuditEntry): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      actorId: entry.actorId ?? null,
      actorRole: entry.actorRole ?? null,
      action: entry.action,
      entityType: entry.entityType ?? null,
      entityId: entry.entityId ?? null,
      ipHash: entry.ipHash ?? null,
      userAgent: entry.userAgent ?? null,
      metadata: entry.metadata ?? {},
    });
  } catch {
    // The audit table must never take down a request; callers log the failure separately.
  }
}
