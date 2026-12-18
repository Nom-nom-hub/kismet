import { and, desc, eq, gte, isNull, lte, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  ERROR_CODES,
  type ActiveRestriction,
  type AdminAppealDetail,
  type AuditLogItem,
  type ModerationCaseDetail,
  type ModerationCaseListItem,
  type SafetyAppeal,
  type SafetyOverviewResponse,
  type SafetyReportResult,
  type UserRole,
} from '@kismet/shared';
import {
  canTransitionCase,
  defaultPriorityForCategory,
  getReportCategory,
  RESTRICTION_ACTION_BY_TYPE,
  type ReportCategory,
} from '@kismet/moderation';
import {
  accountRestrictions,
  appeals,
  auditLogs,
  moderationActions,
  moderationCases,
  profiles,
  reports,
  users,
  type Database,
} from '@kismet/database';
import type {
  AppealDecisionInput,
  CaseNoteInput,
  CaseQueueQuery,
  CaseTransitionInput,
  CreateAppealInput,
  EnforceRestrictionInput,
} from '@kismet/validation';
import type { RequestMeta } from '../context.js';
import { AppError } from '../errors.js';
import { writeAudit } from './audit.js';
import type { AgeAssuranceService } from './age-assurance.js';
import type { NotificationService } from './notification-service.js';

type AppealRow = typeof appeals.$inferSelect;
type RestrictionRow = typeof accountRestrictions.$inferSelect;

function rowsOf<T>(result: unknown): T[] {
  return (result as { rows?: T[] }).rows ?? [];
}

export interface CreateReportInputLike {
  category: ReportCategory;
  reportedUserId: string;
  contextType: 'video_match' | 'message' | 'profile' | 'room' | 'event' | 'community' | 'other';
  contextId?: string;
  description?: string;
}

function toRestriction(row: RestrictionRow): ActiveRestriction {
  return {
    id: row.id,
    type: row.type,
    scopes: row.scopes,
    reason: row.reason,
    startsAt: row.startsAt.toISOString(),
    expiresAt: row.expiresAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    liftedAt: row.liftedAt?.toISOString() ?? null,
  };
}

function mapAppeal(row: AppealRow, extra?: Partial<SafetyAppeal>): SafetyAppeal {
  return {
    id: row.id,
    userId: row.userId,
    restrictionId: row.restrictionId,
    caseId: row.caseId,
    status: row.status,
    reason: row.reason,
    decisionReason: row.decisionReason,
    decidedAt: row.decidedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    ...extra,
  };
}

export function createTrustService(deps: {
  db: Database;
  ageAssurance: AgeAssuranceService;
  notifications?: Pick<NotificationService, 'create'>;
}) {
  const { db, ageAssurance, notifications } = deps;

  async function roleOf(userId: string): Promise<UserRole | null> {
    const [row] = await db
      .select({ role: users.role })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    return row?.role ?? null;
  }

  async function notifyModeration(
    userId: string,
    data: Record<string, unknown>,
    actorId?: string | null,
  ): Promise<void> {
    try {
      await notifications?.create({
        userId,
        type: 'moderation',
        actorId: actorId ?? null,
        entityType: 'moderation',
        entityId: typeof data.caseId === 'string' ? data.caseId : null,
        data,
      });
    } catch {
      // A notification failure must never block a moderation action.
    }
  }

  async function restrictionsForUser(userId: string): Promise<RestrictionRow[]> {
    return db
      .select()
      .from(accountRestrictions)
      .where(eq(accountRestrictions.userId, userId))
      .orderBy(desc(accountRestrictions.createdAt))
      .limit(50);
  }

  function isActive(row: RestrictionRow, now = new Date()): boolean {
    return (
      row.liftedAt === null &&
      row.startsAt.getTime() <= now.getTime() &&
      (row.expiresAt === null || row.expiresAt.getTime() > now.getTime())
    );
  }

  async function loadAppeal(appealId: string): Promise<AppealRow | null> {
    const [row] = await db.select().from(appeals).where(eq(appeals.id, appealId)).limit(1);
    return row ?? null;
  }

  async function listAppeals(filter: {
    appealId?: string;
    userId?: string;
    status?: string;
    limit: number;
  }) {
    const deciders = alias(users, 'deciders');
    const conditions = [];
    if (filter.appealId) conditions.push(eq(appeals.id, filter.appealId));
    if (filter.userId) conditions.push(eq(appeals.userId, filter.userId));
    if (filter.status) conditions.push(sql`${appeals.status}::text = ${filter.status}`);
    const rows = await db
      .select({
        appeal: appeals,
        username: users.username,
        displayName: profiles.displayName,
        restriction: accountRestrictions,
        caseSummary: moderationCases.summary,
        decidedByUsername: deciders.username,
      })
      .from(appeals)
      .leftJoin(users, eq(users.id, appeals.userId))
      .leftJoin(profiles, eq(profiles.userId, appeals.userId))
      .leftJoin(accountRestrictions, eq(accountRestrictions.id, appeals.restrictionId))
      .leftJoin(moderationCases, eq(moderationCases.id, appeals.caseId))
      .leftJoin(deciders, eq(deciders.id, appeals.decidedById))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(appeals.createdAt))
      .limit(filter.limit);
    return rows.map((row) =>
      mapAppeal(row.appeal, {
        username: row.username ?? undefined,
        displayName: row.displayName ?? undefined,
        caseSummary: row.caseSummary ?? null,
        decidedByUsername: row.decidedByUsername ?? null,
        restriction: row.restriction
          ? {
              id: row.restriction.id,
              type: row.restriction.type,
              scopes: row.restriction.scopes,
              reason: row.restriction.reason,
              expiresAt: row.restriction.expiresAt?.toISOString() ?? null,
              liftedAt: row.restriction.liftedAt?.toISOString() ?? null,
            }
          : null,
      }),
    );
  }

  async function getCaseDetail(caseId: string): Promise<ModerationCaseDetail> {
    const assignedModerator = alias(users, 'assigned_moderator');
    const [row] = await db
      .select({
        moderationCase: moderationCases,
        subjectUsername: users.username,
        assignedModeratorUsername: assignedModerator.username,
      })
      .from(moderationCases)
      .leftJoin(users, eq(users.id, moderationCases.subjectUserId))
      .leftJoin(assignedModerator, eq(assignedModerator.id, moderationCases.assignedModeratorId))
      .where(eq(moderationCases.id, caseId))
      .limit(1);
    if (!row) throw new AppError(ERROR_CODES.NOT_FOUND, 'Moderation case not found.');
    const caseRow = row.moderationCase;

    const reportRows = await db
      .select({ report: reports, reporterUsername: users.username })
      .from(reports)
      .leftJoin(users, eq(users.id, reports.reporterId))
      .where(eq(reports.caseId, caseId))
      .orderBy(desc(reports.createdAt));
    const actionRows = await db
      .select({
        action: moderationActions,
        authorUsername: users.username,
      })
      .from(moderationActions)
      .leftJoin(users, eq(users.id, moderationActions.moderatorId))
      .where(eq(moderationActions.caseId, caseId))
      .orderBy(desc(moderationActions.createdAt));

    const restrictionRows = caseRow.subjectUserId
      ? await restrictionsForUser(caseRow.subjectUserId)
      : [];
    const appealRows = caseRow.subjectUserId
      ? await db
          .select()
          .from(appeals)
          .where(eq(appeals.userId, caseRow.subjectUserId))
          .orderBy(desc(appeals.createdAt))
          .limit(20)
      : [];

    const notes = actionRows
      .filter((entry) => entry.action.actionType === 'note')
      .map((entry) => ({
        id: entry.action.id,
        authorId: entry.action.moderatorId,
        authorUsername: entry.authorUsername ?? null,
        notes: entry.action.notes ?? entry.action.reason,
        createdAt: entry.action.createdAt.toISOString(),
      }));
    const actions = actionRows
      .filter((entry) => entry.action.actionType !== 'note')
      .map((entry) => ({
        id: entry.action.id,
        actionType: entry.action.actionType,
        moderatorId: entry.action.moderatorId,
        moderatorUsername: entry.authorUsername ?? null,
        reason: entry.action.reason,
        notes: entry.action.notes,
        metadata: entry.action.metadata,
        createdAt: entry.action.createdAt.toISOString(),
      }));

    return {
      case: {
        id: caseRow.id,
        status: caseRow.status,
        priority: caseRow.priority,
        summary: caseRow.summary,
        subjectUserId: caseRow.subjectUserId,
        subjectUsername: row.subjectUsername ?? null,
        assignedModeratorId: caseRow.assignedModeratorId,
        assignedModeratorUsername: row.assignedModeratorUsername ?? null,
        reportCount: reportRows.length,
        categories: [...new Set(reportRows.map((row) => row.report.category))],
        openAppeals: appealRows.filter(
          (appeal) => appeal.status === 'submitted' || appeal.status === 'under_review',
        ).length,
        openedAt: caseRow.openedAt.toISOString(),
        updatedAt: caseRow.updatedAt.toISOString(),
        closedAt: caseRow.closedAt?.toISOString() ?? null,
        resolution: caseRow.resolution,
      },
      evidence: reportRows.map((row) => ({
        reportId: row.report.id,
        category: row.report.category,
        contextType: row.report.contextType,
        contextId: row.report.contextId,
        snapshot: row.report.contextSnapshot,
        reporterId: row.report.reporterId,
        reporterUsername: row.reporterUsername ?? null,
        description: row.report.description,
        createdAt: row.report.createdAt.toISOString(),
      })),
      notes,
      actions,
      restrictions: restrictionRows.map(toRestriction),
      appeals: appealRows.map((appeal) => mapAppeal(appeal)),
    };
  }

  return {
    async getOverview(userId: string): Promise<SafetyOverviewResponse> {
      const now = new Date();
      const restrictionRows = await restrictionsForUser(userId);
      const active = restrictionRows.filter((row) => isActive(row, now));
      const expired = restrictionRows.filter(
        (row) =>
          row.expiresAt !== null &&
          row.expiresAt.getTime() <= now.getTime() &&
          row.liftedAt === null,
      );
      const myAppeals = await listAppeals({ userId, limit: 20 });
      const reportRows = await db
        .select({
          id: reports.id,
          category: reports.category,
          contextType: reports.contextType,
          status: reports.status,
          caseId: reports.caseId,
          createdAt: reports.createdAt,
        })
        .from(reports)
        .where(eq(reports.reporterId, userId))
        .orderBy(desc(reports.createdAt))
        .limit(20);
      return {
        restrictions: active.map(toRestriction),
        expiredRestrictions: expired.slice(0, 5).map(toRestriction),
        appeals: myAppeals,
        ageAssurance: await ageAssurance.getOverview(userId),
        reports: reportRows.map((row) => ({
          id: row.id,
          category: row.category,
          contextType: row.contextType,
          status: row.status,
          caseId: row.caseId,
          createdAt: row.createdAt.toISOString(),
        })),
      };
    },

    async createReport(
      reporterId: string,
      input: CreateReportInputLike,
      meta: RequestMeta,
      actorRole?: UserRole,
    ): Promise<SafetyReportResult> {
      if (reporterId === input.reportedUserId) {
        throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'You cannot report yourself.', [
          { path: 'reportedUserId', message: 'You cannot report yourself' },
        ]);
      }
      const [subject] = await db
        .select({ id: users.id, status: users.status })
        .from(users)
        .where(eq(users.id, input.reportedUserId))
        .limit(1);
      if (!subject) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'That member was not found.');
      }
      if (input.category === 'other' && (!input.description || input.description.length < 10)) {
        throw new AppError(
          ERROR_CODES.VALIDATION_ERROR,
          'Tell us what happened (at least 10 characters).',
          [{ path: 'description', message: 'Tell us what happened (at least 10 characters)' }],
        );
      }
      if (input.contextType !== 'profile' && !input.contextId) {
        throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'This report needs a context reference.', [
          { path: 'contextId', message: 'A context reference is required for this report type' },
        ]);
      }
      const category = getReportCategory(input.category);
      const priority = defaultPriorityForCategory(input.category);
      const description = input.description?.trim() || null;
      const summary = `${category.label}: ${description ?? 'No note provided'}`.slice(0, 500);
      const snapshot: Record<string, unknown> = {
        contextType: input.contextType,
        contextId: input.contextId ?? input.reportedUserId,
        reportedUserId: input.reportedUserId,
        ...(description ? { excerpt: description.slice(0, 500) } : {}),
      };

      const result = await db.transaction(async (tx) => {
        const [caseRow] = await tx
          .insert(moderationCases)
          .values({
            subjectUserId: input.reportedUserId,
            priority,
            summary,
            status: 'open',
          })
          .returning();
        if (!caseRow) throw new Error('Moderation case insert returned no row');
        const [reportRow] = await tx
          .insert(reports)
          .values({
            reporterId,
            reportedUserId: input.reportedUserId,
            category: input.category,
            description,
            status: 'open',
            priority,
            contextType: input.contextType,
            contextId: input.contextId ?? input.reportedUserId,
            contextSnapshot: snapshot,
            caseId: caseRow.id,
          })
          .returning();
        if (!reportRow) throw new Error('Report insert returned no row');
        return { reportRow, caseRow };
      });

      const role = actorRole ?? (await roleOf(reporterId));
      await writeAudit(db, {
        actorId: reporterId,
        actorRole: role,
        action: 'report.create',
        entityType: 'report',
        entityId: result.reportRow.id,
        ipHash: meta.ipHash,
        userAgent: meta.userAgent,
        metadata: {
          category: input.category,
          contextType: input.contextType,
          contextId: input.contextId ?? null,
          reportedUserId: input.reportedUserId,
          caseId: result.caseRow.id,
        },
      });
      await writeAudit(db, {
        actorId: reporterId,
        actorRole: role,
        action: 'moderation.case_opened',
        entityType: 'moderation_case',
        entityId: result.caseRow.id,
        ipHash: meta.ipHash,
        userAgent: meta.userAgent,
        metadata: { reportId: result.reportRow.id, priority },
      });
      return {
        reportId: result.reportRow.id,
        caseId: result.caseRow.id,
        status: result.reportRow.status,
      };
    },

    // --- Appeals ------------------------------------------------------------

    async listMyAppeals(userId: string): Promise<SafetyAppeal[]> {
      return listAppeals({ userId, limit: 20 });
    },

    async createAppeal(
      userId: string,
      input: CreateAppealInput,
      meta: RequestMeta,
      actorRole?: UserRole,
    ): Promise<SafetyAppeal> {
      const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      if (!user) throw new AppError(ERROR_CODES.UNAUTHENTICATED, 'Sign in to continue.');
      const restrictionRows = await restrictionsForUser(userId);
      const active = restrictionRows.filter((row) => isActive(row));
      const eligible = active.filter((row) => row.type !== 'warning');
      let restriction: RestrictionRow | null;
      if (input.restrictionId) {
        restriction =
          restrictionRows.find((row) => row.id === input.restrictionId && isActive(row)) ?? null;
        if (!restriction) {
          throw new AppError(
            ERROR_CODES.NOT_FOUND,
            'That restriction is not active on your account.',
          );
        }
      } else {
        restriction = eligible[0] ?? null;
      }
      if (!restriction && active.length > 0) {
        throw new AppError(
          ERROR_CODES.FORBIDDEN,
          'A warning does not need an appeal. Contact support if you have a question.',
        );
      }
      const suspendedStatus = user.status === 'suspended';
      if (!restriction && !suspendedStatus) {
        throw new AppError(
          ERROR_CODES.FORBIDDEN,
          'Only members with an active restriction or suspension can submit an appeal.',
        );
      }
      const open = await db
        .select({ id: appeals.id })
        .from(appeals)
        .where(
          and(
            eq(appeals.userId, userId),
            sql`${appeals.status} in ('submitted', 'under_review')`,
            restriction
              ? eq(appeals.restrictionId, restriction.id)
              : sql`${appeals.restrictionId} is null`,
          ),
        )
        .limit(1);
      if (open.length > 0) {
        throw new AppError(
          ERROR_CODES.CONFLICT,
          'You already have an open appeal for this restriction.',
        );
      }

      let caseId: string | null = null;
      if (restriction?.moderationActionId) {
        const [action] = await db
          .select({ caseId: moderationActions.caseId })
          .from(moderationActions)
          .where(eq(moderationActions.id, restriction.moderationActionId))
          .limit(1);
        caseId = action?.caseId ?? null;
      }
      const [created] = await db
        .insert(appeals)
        .values({
          userId,
          restrictionId: restriction?.id ?? null,
          caseId,
          reason: input.reason,
          status: 'submitted',
        })
        .returning();
      if (!created) throw new Error('Appeal insert returned no row');
      await writeAudit(db, {
        actorId: userId,
        actorRole: actorRole ?? user.role,
        action: 'appeal.submit',
        entityType: 'appeal',
        entityId: created.id,
        ipHash: meta.ipHash,
        userAgent: meta.userAgent,
        metadata: { restrictionId: restriction?.id ?? null, caseId },
      });
      return mapAppeal(created);
    },

    async listAppealsForModeration(query: {
      status?: string;
      limit: number;
    }): Promise<SafetyAppeal[]> {
      return listAppeals(query);
    },

    async getAppealDetailForAdmin(appealId: string): Promise<AdminAppealDetail> {
      const [appeal] = await listAppeals({ appealId, limit: 1 });
      if (!appeal) throw new AppError(ERROR_CODES.NOT_FOUND, 'Appeal not found.');
      const [subjectRow] = await db
        .select({
          id: users.id,
          username: users.username,
          email: users.email,
          status: users.status,
          displayName: profiles.displayName,
        })
        .from(users)
        .leftJoin(profiles, eq(profiles.userId, users.id))
        .where(eq(users.id, appeal.userId))
        .limit(1);
      return {
        appeal,
        case: appeal.caseId ? await getCaseDetail(appeal.caseId) : null,
        subject: subjectRow
          ? {
              id: subjectRow.id,
              username: subjectRow.username,
              email: subjectRow.email,
              status: subjectRow.status,
              displayName: subjectRow.displayName,
            }
          : null,
      };
    },

    async decideAppeal(
      moderatorId: string,
      appealId: string,
      input: AppealDecisionInput,
      meta: RequestMeta,
      actorRole?: UserRole,
    ): Promise<SafetyAppeal> {
      const appeal = await loadAppeal(appealId);
      if (!appeal) throw new AppError(ERROR_CODES.NOT_FOUND, 'Appeal not found.');
      if (appeal.status !== 'submitted' && appeal.status !== 'under_review') {
        throw new AppError(ERROR_CODES.CONFLICT, 'This appeal has already been decided.');
      }
      const now = new Date();
      const role = actorRole ?? (await roleOf(moderatorId));
      const decision = input.decision === 'overturn' ? 'overturned' : 'upheld';

      await db.transaction(async (tx) => {
        if (input.decision === 'overturn' && appeal.restrictionId) {
          const [lifted] = await tx
            .update(accountRestrictions)
            .set({ liftedAt: now, liftedById: moderatorId })
            .where(
              and(
                eq(accountRestrictions.id, appeal.restrictionId),
                isNull(accountRestrictions.liftedAt),
              ),
            )
            .returning();
          if (lifted) {
            await tx.insert(moderationActions).values({
              caseId: appeal.caseId,
              moderatorId,
              targetUserId: appeal.userId,
              actionType: 'lift_restriction',
              reason: input.reason,
              metadata: { appealId, restrictionId: lifted.id, decision: 'overturn' },
            });
          }
        }
        if (input.decision === 'overturn') {
          await tx
            .update(users)
            .set({ status: 'active', updatedAt: now })
            .where(and(eq(users.id, appeal.userId), eq(users.status, 'suspended')));
        }
        await tx
          .update(appeals)
          .set({
            status: decision,
            decisionReason: input.reason,
            decidedById: moderatorId,
            decidedAt: now,
            updatedAt: now,
          })
          .where(eq(appeals.id, appeal.id));
      });

      await writeAudit(db, {
        actorId: moderatorId,
        actorRole: role,
        action: input.decision === 'overturn' ? 'appeal.overturn' : 'appeal.uphold',
        entityType: 'appeal',
        entityId: appeal.id,
        ipHash: meta.ipHash,
        userAgent: meta.userAgent,
        metadata: {
          userId: appeal.userId,
          restrictionId: appeal.restrictionId,
          caseId: appeal.caseId,
          decision,
        },
      });
      if (input.decision === 'overturn' && appeal.restrictionId) {
        await writeAudit(db, {
          actorId: moderatorId,
          actorRole: role,
          action: 'restriction.lift',
          entityType: 'account_restriction',
          entityId: appeal.restrictionId,
          ipHash: meta.ipHash,
          userAgent: meta.userAgent,
          metadata: { userId: appeal.userId, reason: input.reason, appealId: appeal.id },
        });
      }
      await notifyModeration(
        appeal.userId,
        {
          event: input.decision === 'overturn' ? 'appeal_overturned' : 'appeal_upheld',
          appealId: appeal.id,
          caseId: appeal.caseId,
          reason: input.reason,
        },
        moderatorId,
      );
      const updated = await loadAppeal(appeal.id);
      return mapAppeal(updated ?? appeal);
    },

    // --- Moderation cases ---------------------------------------------------

    async listCases(query: CaseQueueQuery, viewerId?: string): Promise<ModerationCaseListItem[]> {
      const conditions = [];
      if (query.status) conditions.push(sql`mc.status::text = ${query.status}`);
      if (query.priority) conditions.push(sql`mc.priority::text = ${query.priority}`);
      if (query.category) {
        conditions.push(
          sql`exists (select 1 from reports rc where rc.case_id = mc.id and rc.category::text = ${query.category})`,
        );
      }
      if (query.assigned === 'unassigned') conditions.push(sql`mc.assigned_moderator_id is null`);
      if (query.assigned === 'me' && viewerId) {
        conditions.push(sql`mc.assigned_moderator_id = ${viewerId}::uuid`);
      }
      const rows = rowsOf<{
        id: string;
        status: ModerationCaseListItem['status'];
        priority: ModerationCaseListItem['priority'];
        summary: string;
        subjectUserId: string | null;
        subjectUsername: string | null;
        assignedModeratorId: string | null;
        assignedModeratorUsername: string | null;
        reportCount: number;
        categories: string[] | null;
        openAppeals: number;
        openedAt: string;
        updatedAt: string;
        closedAt: string | null;
      }>(
        await db.execute(sql`
          select mc.id, mc.status::text as status, mc.priority::text as priority, mc.summary,
                 mc.subject_user_id as "subjectUserId", u.username as "subjectUsername",
                 mc.assigned_moderator_id as "assignedModeratorId",
                 am.username as "assignedModeratorUsername",
                 (select count(*)::int from reports r where r.case_id = mc.id) as "reportCount",
                 (select array_agg(distinct r.category::text) from reports r where r.case_id = mc.id) as categories,
                 (select count(*)::int from appeals a where a.user_id = mc.subject_user_id
                    and a.status in ('submitted', 'under_review')) as "openAppeals",
                 mc.opened_at as "openedAt", mc.updated_at as "updatedAt", mc.closed_at as "closedAt"
          from moderation_cases mc
          left join users u on u.id = mc.subject_user_id
          left join users am on am.id = mc.assigned_moderator_id
          where ${conditions.length > 0 ? sql.join(conditions, sql` and `) : sql`true`}
          order by case mc.priority when 'urgent' then 1 when 'high' then 2 when 'medium' then 3 else 4 end,
                   mc.opened_at desc
          limit ${query.limit}
        `),
      );
      return rows.map((row) => ({
        ...row,
        assignedModeratorUsername: row.assignedModeratorUsername ?? null,
        reportCount: Number(row.reportCount),
        openAppeals: Number(row.openAppeals),
        categories: row.categories ?? [],
        openedAt: new Date(row.openedAt).toISOString(),
        updatedAt: new Date(row.updatedAt).toISOString(),
        closedAt: row.closedAt ? new Date(row.closedAt).toISOString() : null,
      }));
    },

    getCaseDetail,

    async assignCase(
      moderatorId: string,
      caseId: string,
      assigneeId: string | undefined,
      meta: RequestMeta,
      actorRole?: UserRole,
    ): Promise<ModerationCaseDetail> {
      const targetId = assigneeId ?? moderatorId;
      const [assignee] = await db
        .select({ id: users.id, role: users.role })
        .from(users)
        .where(eq(users.id, targetId))
        .limit(1);
      if (!assignee || !['moderator', 'admin', 'super_admin'].includes(assignee.role)) {
        throw new AppError(
          ERROR_CODES.VALIDATION_ERROR,
          'Cases can only be assigned to a moderator.',
          [{ path: 'moderatorId', message: 'Choose a moderator' }],
        );
      }
      const [caseRow] = await db
        .select()
        .from(moderationCases)
        .where(eq(moderationCases.id, caseId))
        .limit(1);
      if (!caseRow) throw new AppError(ERROR_CODES.NOT_FOUND, 'Moderation case not found.');
      await db
        .update(moderationCases)
        .set({ assignedModeratorId: targetId, updatedAt: new Date() })
        .where(eq(moderationCases.id, caseId));
      await writeAudit(db, {
        actorId: moderatorId,
        actorRole: actorRole ?? (await roleOf(moderatorId)),
        action: 'moderation.case_assigned',
        entityType: 'moderation_case',
        entityId: caseId,
        ipHash: meta.ipHash,
        userAgent: meta.userAgent,
        metadata: {
          assignedModeratorId: targetId,
          previousModeratorId: caseRow.assignedModeratorId,
          targetUserId: caseRow.subjectUserId,
        },
      });
      return getCaseDetail(caseId);
    },

    async addCaseNote(
      moderatorId: string,
      caseId: string,
      input: CaseNoteInput,
      meta: RequestMeta,
      actorRole?: UserRole,
    ): Promise<ModerationCaseDetail> {
      const [caseRow] = await db
        .select()
        .from(moderationCases)
        .where(eq(moderationCases.id, caseId))
        .limit(1);
      if (!caseRow) throw new AppError(ERROR_CODES.NOT_FOUND, 'Moderation case not found.');
      const [action] = await db
        .insert(moderationActions)
        .values({
          caseId,
          moderatorId,
          targetUserId: caseRow.subjectUserId,
          actionType: 'note',
          reason: 'Case note',
          notes: input.note,
        })
        .returning();
      await writeAudit(db, {
        actorId: moderatorId,
        actorRole: actorRole ?? (await roleOf(moderatorId)),
        action: 'moderation.note_added',
        entityType: 'moderation_case',
        entityId: caseId,
        ipHash: meta.ipHash,
        userAgent: meta.userAgent,
        metadata: { noteId: action?.id ?? null, targetUserId: caseRow.subjectUserId },
      });
      return getCaseDetail(caseId);
    },

    async transitionCase(
      moderatorId: string,
      caseId: string,
      input: CaseTransitionInput,
      meta: RequestMeta,
      actorRole?: UserRole,
    ): Promise<ModerationCaseDetail> {
      const [caseRow] = await db
        .select()
        .from(moderationCases)
        .where(eq(moderationCases.id, caseId))
        .limit(1);
      if (!caseRow) throw new AppError(ERROR_CODES.NOT_FOUND, 'Moderation case not found.');
      if (!canTransitionCase(caseRow.status, input.status)) {
        throw new AppError(
          ERROR_CODES.CONFLICT,
          `A case cannot move from ${caseRow.status} to ${input.status}.`,
        );
      }
      if (input.status === 'closed' && !input.resolution && !caseRow.resolution) {
        throw new AppError(
          ERROR_CODES.VALIDATION_ERROR,
          'Add a resolution before closing the case.',
          [{ path: 'resolution', message: 'A resolution is required to close a case' }],
        );
      }
      const now = new Date();
      await db.transaction(async (tx) => {
        await tx
          .update(moderationCases)
          .set({
            status: input.status,
            ...(input.resolution !== undefined ? { resolution: input.resolution } : {}),
            ...(input.status === 'closed' ? { closedAt: now } : {}),
            updatedAt: now,
          })
          .where(eq(moderationCases.id, caseId));
        if (input.status === 'closed') {
          await tx
            .update(reports)
            .set({ status: 'resolved', resolvedAt: now, updatedAt: now })
            .where(
              and(
                eq(reports.caseId, caseId),
                sql`${reports.status} not in ('dismissed', 'duplicate')`,
              ),
            );
        }
      });
      await writeAudit(db, {
        actorId: moderatorId,
        actorRole: actorRole ?? (await roleOf(moderatorId)),
        action: 'moderation.case_transition',
        entityType: 'moderation_case',
        entityId: caseId,
        ipHash: meta.ipHash,
        userAgent: meta.userAgent,
        metadata: { from: caseRow.status, to: input.status, targetUserId: caseRow.subjectUserId },
      });
      return getCaseDetail(caseId);
    },

    async enforceRestriction(
      moderatorId: string,
      caseId: string,
      input: EnforceRestrictionInput,
      meta: RequestMeta,
      actorRole?: UserRole,
    ): Promise<{ actionId: string; restrictionId: string | null; detail: ModerationCaseDetail }> {
      const [caseRow] = await db
        .select()
        .from(moderationCases)
        .where(eq(moderationCases.id, caseId))
        .limit(1);
      if (!caseRow) throw new AppError(ERROR_CODES.NOT_FOUND, 'Moderation case not found.');
      if (!caseRow.subjectUserId) {
        throw new AppError(
          ERROR_CODES.VALIDATION_ERROR,
          'This case has no subject account, so a restriction cannot be applied.',
        );
      }
      const subjectId = caseRow.subjectUserId;
      const actionType = RESTRICTION_ACTION_BY_TYPE[input.type];
      const now = new Date();
      const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;

      const created = await db.transaction(async (tx) => {
        const [action] = await tx
          .insert(moderationActions)
          .values({
            caseId,
            moderatorId,
            targetUserId: subjectId,
            actionType,
            reason: input.reason,
            notes: input.notes ?? null,
            metadata: {
              restrictionType: input.type,
              scopes: input.scopes,
              expiresAt: expiresAt?.toISOString() ?? null,
            },
          })
          .returning();
        if (!action) throw new Error('Moderation action insert returned no row');
        let restrictionId: string | null = null;
        if (input.type !== 'warning') {
          const [restriction] = await tx
            .insert(accountRestrictions)
            .values({
              userId: subjectId,
              type: input.type,
              scopes: input.scopes,
              reason: input.reason,
              issuedById: moderatorId,
              moderationActionId: action.id,
              expiresAt,
            })
            .returning();
          if (!restriction) throw new Error('Restriction insert returned no row');
          restrictionId = restriction.id;
        }
        const nextStatus = canTransitionCase(caseRow.status, 'actioned')
          ? 'actioned'
          : caseRow.status;
        await tx
          .update(moderationCases)
          .set({ status: nextStatus, updatedAt: now })
          .where(eq(moderationCases.id, caseId));
        await tx
          .update(reports)
          .set({ status: 'resolved', resolvedAt: now, updatedAt: now })
          .where(eq(reports.caseId, caseId));
        return { actionId: action.id, restrictionId };
      });

      const role = actorRole ?? (await roleOf(moderatorId));
      await writeAudit(db, {
        actorId: moderatorId,
        actorRole: role,
        action: 'moderation.enforce',
        entityType: 'moderation_case',
        entityId: caseId,
        ipHash: meta.ipHash,
        userAgent: meta.userAgent,
        metadata: {
          actionId: created.actionId,
          actionType,
          restrictionId: created.restrictionId,
          targetUserId: subjectId,
          type: input.type,
          scopes: input.scopes,
          expiresAt: expiresAt?.toISOString() ?? null,
        },
      });
      if (created.restrictionId) {
        await writeAudit(db, {
          actorId: moderatorId,
          actorRole: role,
          action: 'restriction.create',
          entityType: 'account_restriction',
          entityId: created.restrictionId,
          ipHash: meta.ipHash,
          userAgent: meta.userAgent,
          metadata: {
            userId: subjectId,
            type: input.type,
            scopes: input.scopes,
            expiresAt: expiresAt?.toISOString() ?? null,
            reason: input.reason,
          },
        });
      }
      await notifyModeration(
        subjectId,
        {
          event: input.type === 'warning' ? 'warning_issued' : 'restriction_issued',
          restrictionId: created.restrictionId,
          caseId,
          type: input.type,
          reason: input.reason,
          expiresAt: expiresAt?.toISOString() ?? null,
        },
        moderatorId,
      );
      return {
        actionId: created.actionId,
        restrictionId: created.restrictionId,
        detail: await getCaseDetail(caseId),
      };
    },

    async liftRestriction(
      moderatorId: string,
      restrictionId: string,
      reason: string,
      meta: RequestMeta,
      actorRole?: UserRole,
    ): Promise<{ lifted: true }> {
      const [row] = await db
        .select()
        .from(accountRestrictions)
        .where(eq(accountRestrictions.id, restrictionId))
        .limit(1);
      if (!row) throw new AppError(ERROR_CODES.NOT_FOUND, 'Restriction not found.');
      if (row.liftedAt) {
        throw new AppError(ERROR_CODES.CONFLICT, 'This restriction is already lifted.');
      }
      const now = new Date();
      let caseId: string | null = null;
      if (row.moderationActionId) {
        const [action] = await db
          .select({ caseId: moderationActions.caseId })
          .from(moderationActions)
          .where(eq(moderationActions.id, row.moderationActionId))
          .limit(1);
        caseId = action?.caseId ?? null;
      }
      await db.transaction(async (tx) => {
        await tx
          .update(accountRestrictions)
          .set({ liftedAt: now, liftedById: moderatorId })
          .where(eq(accountRestrictions.id, restrictionId));
        await tx.insert(moderationActions).values({
          caseId,
          moderatorId,
          targetUserId: row.userId,
          actionType: 'lift_restriction',
          reason,
          metadata: { restrictionId },
        });
        await tx
          .update(users)
          .set({ status: 'active', updatedAt: now })
          .where(and(eq(users.id, row.userId), eq(users.status, 'suspended')));
      });
      const role = actorRole ?? (await roleOf(moderatorId));
      await writeAudit(db, {
        actorId: moderatorId,
        actorRole: role,
        action: 'restriction.lift',
        entityType: 'account_restriction',
        entityId: restrictionId,
        ipHash: meta.ipHash,
        userAgent: meta.userAgent,
        metadata: { userId: row.userId, reason, caseId },
      });
      return { lifted: true };
    },

    async listAuditLogs(query: {
      actor?: string;
      target?: string;
      action?: string;
      entityType?: string;
      from?: string;
      to?: string;
      limit: number;
    }): Promise<AuditLogItem[]> {
      const actors = alias(users, 'actors');
      const conditions = [];
      const like = (value: string) => `%${value.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
      if (query.action) {
        conditions.push(sql`${auditLogs.action} ilike ${like(query.action)}`);
      }
      if (query.entityType) conditions.push(eq(auditLogs.entityType, query.entityType));
      if (query.actor) {
        const term = like(query.actor);
        conditions.push(
          sql`(${actors.username} ilike ${term} or ${actors.email} ilike ${term} or ${auditLogs.actorId}::text = ${query.actor})`,
        );
      }
      if (query.target) {
        const term = like(query.target);
        conditions.push(
          sql`(${auditLogs.entityId} ilike ${term} or ${auditLogs.metadata}::text ilike ${term})`,
        );
      }
      if (query.from) conditions.push(gte(auditLogs.createdAt, new Date(query.from)));
      if (query.to) conditions.push(lte(auditLogs.createdAt, new Date(query.to)));
      const rows = await db
        .select({ log: auditLogs, actorUsername: actors.username })
        .from(auditLogs)
        .leftJoin(actors, eq(actors.id, auditLogs.actorId))
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(desc(auditLogs.id))
        .limit(query.limit);
      return rows.map((row) => ({
        id: row.log.id,
        actorId: row.log.actorId,
        actorRole: row.log.actorRole,
        actorUsername: row.actorUsername ?? null,
        action: row.log.action,
        entityType: row.log.entityType,
        entityId: row.log.entityId,
        metadata: row.log.metadata,
        createdAt: row.log.createdAt.toISOString(),
      }));
    },

    /** Helper used by membership checks/tests. */
    async activeRestrictionsFor(userId: string): Promise<ActiveRestriction[]> {
      const now = new Date();
      return (await restrictionsForUser(userId))
        .filter((row) => isActive(row, now))
        .map(toRestriction);
    },
  };
}

export type TrustService = ReturnType<typeof createTrustService>;
