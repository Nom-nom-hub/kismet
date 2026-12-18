import type { AppealStatus, CasePriority, CaseStatus, RestrictionType } from '@kismet/moderation';

export interface ActiveRestriction {
  id: string;
  type: RestrictionType;
  scopes: string[];
  reason: string;
  startsAt: string;
  expiresAt: string | null;
  createdAt: string;
  liftedAt?: string | null;
}

export interface SafetyAppeal {
  id: string;
  userId: string;
  username?: string;
  displayName?: string;
  restrictionId: string | null;
  caseId: string | null;
  caseSummary?: string | null;
  decidedByUsername?: string | null;
  status: AppealStatus;
  reason: string;
  decisionReason: string | null;
  decidedAt: string | null;
  createdAt: string;
  restriction?: {
    id: string;
    type: RestrictionType;
    scopes: string[];
    reason: string;
    expiresAt: string | null;
    liftedAt: string | null;
  } | null;
}

export interface AgeAssuranceCheckSummary {
  id: string;
  provider: string;
  status: 'pending' | 'verified' | 'failed';
  assuranceLevel: string | null;
  reference: string | null;
  createdAt: string;
}

export interface AgeAssuranceOverview {
  agePolicyVersion: string;
  status: 'self_declared' | 'provider_verified' | 'exempt';
  dateOfBirth: string | null;
  ageAssuredAt: string | null;
  isAdult: boolean;
  provider: {
    name: string;
    configured: boolean;
    mode: 'none' | 'test' | 'provider';
    notice: string;
  };
  selfDeclarationAccepted: boolean;
  checks: AgeAssuranceCheckSummary[];
}

export interface SafetyOverviewResponse {
  restrictions: ActiveRestriction[];
  expiredRestrictions: ActiveRestriction[];
  appeals: SafetyAppeal[];
  ageAssurance: AgeAssuranceOverview;
  reports: Array<{
    id: string;
    category: string;
    contextType: string;
    status: string;
    caseId: string | null;
    createdAt: string;
  }>;
}

export interface SafetyReportResult {
  reportId: string;
  caseId: string;
  status: string;
}

export interface ModerationCaseListItem {
  id: string;
  status: CaseStatus;
  priority: CasePriority;
  summary: string;
  subjectUserId: string | null;
  subjectUsername: string | null;
  assignedModeratorId: string | null;
  assignedModeratorUsername?: string | null;
  reportCount: number;
  categories: string[];
  openAppeals: number;
  openedAt: string;
  updatedAt: string;
  closedAt: string | null;
}

export interface ModerationEvidenceRef {
  reportId: string;
  category: string;
  contextType: string;
  contextId: string | null;
  snapshot: Record<string, unknown>;
  reporterId: string | null;
  reporterUsername?: string | null;
  description: string | null;
  createdAt: string;
}

export interface ModerationCaseDetail {
  case: ModerationCaseListItem & {
    resolution: string | null;
  };
  evidence: ModerationEvidenceRef[];
  notes: Array<{
    id: string;
    authorId: string | null;
    authorUsername: string | null;
    notes: string;
    createdAt: string;
  }>;
  actions: Array<{
    id: string;
    actionType: string;
    moderatorId: string | null;
    moderatorUsername?: string | null;
    reason: string;
    notes: string | null;
    metadata: Record<string, unknown>;
    createdAt: string;
  }>;
  restrictions: ActiveRestriction[];
  appeals: SafetyAppeal[];
}

export interface AuditLogItem {
  id: number;
  actorId: string | null;
  actorRole: string | null;
  actorUsername?: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}
