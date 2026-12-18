/**
 * Trust & Safety taxonomy shared by reporting UI, the API and the admin app.
 * Case workflows, queues and enforcement land in Phase 7.
 */
export const REPORT_CATEGORIES = [
  {
    id: 'harassment',
    label: 'Harassment or bullying',
    description: 'Threats, targeted abuse, sexual harassment or hateful conduct.',
    defaultPriority: 'high',
  },
  {
    id: 'impersonation',
    label: 'Impersonation',
    description: 'Pretending to be someone else or a Kismet staff member.',
    defaultPriority: 'high',
  },
  {
    id: 'spam',
    label: 'Spam or scam',
    description: 'Advertising, phishing, scams or repeated unwanted messages.',
    defaultPriority: 'medium',
  },
  {
    id: 'suspicious_behavior',
    label: 'Suspicious behavior',
    description: 'Bots, requests for money or personal data, or attempts to move off-platform.',
    defaultPriority: 'high',
  },
  {
    id: 'sexual_content',
    label: 'Sexual content',
    description: 'Unwanted sexual content or nudity.',
    defaultPriority: 'urgent',
  },
  {
    id: 'hate_speech',
    label: 'Hate speech',
    description: 'Attacks based on identity or protected characteristics.',
    defaultPriority: 'high',
  },
  {
    id: 'violence_threats',
    label: 'Violence or threats',
    description: 'Threats of violence or self-harm, or sharing violent content.',
    defaultPriority: 'urgent',
  },
  {
    id: 'other',
    label: 'Something else',
    description: 'Anything that does not fit another category.',
    defaultPriority: 'low',
  },
] as const;

export type ReportCategory = (typeof REPORT_CATEGORIES)[number]['id'];

export const REPORT_CATEGORY_IDS = REPORT_CATEGORIES.map((category) => category.id) as [
  ReportCategory,
  ...ReportCategory[],
];

export const CASE_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export type CasePriority = (typeof CASE_PRIORITIES)[number];

export const RESTRICTION_TYPES = ['warning', 'feature_restriction', 'suspension', 'ban'] as const;
export type RestrictionType = (typeof RESTRICTION_TYPES)[number];

export const RESTRICTION_SCOPES = [
  'matchmaking',
  'messaging',
  'rooms',
  'discovery',
  'events',
] as const;
export type RestrictionScope = (typeof RESTRICTION_SCOPES)[number];

export const REPORT_STATUSES = [
  'open',
  'triaged',
  'under_review',
  'resolved',
  'dismissed',
  'duplicate',
] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const MODERATION_ACTION_TYPES = [
  'warn',
  'content_remove',
  'restrict',
  'suspend',
  'ban',
  'unban',
  'lift_restriction',
  'dismiss',
  'escalate',
  'note',
] as const;
export type ModerationActionType = (typeof MODERATION_ACTION_TYPES)[number];

export const CONTEXT_TYPES = [
  'video_match',
  'message',
  'profile',
  'room',
  'event',
  'community',
  'other',
] as const;
export type ModerationContextType = (typeof CONTEXT_TYPES)[number];

export function isReportCategory(value: string): value is ReportCategory {
  return REPORT_CATEGORY_IDS.includes(value as ReportCategory);
}

export function getReportCategory(id: ReportCategory) {
  const found = REPORT_CATEGORIES.find((category) => category.id === id);
  if (!found) throw new Error(`Unknown report category: ${id}`);
  return found;
}

/** Default triage priority for a report category. Moderators can override it. */
export function defaultPriorityForCategory(id: ReportCategory): CasePriority {
  return getReportCategory(id).defaultPriority;
}

const PRIORITY_RANK: Record<CasePriority, number> = { low: 1, medium: 2, high: 3, urgent: 4 };

/** Raise (never lower) a priority, used when several reports merge into one case. */
export function escalatePriority(current: CasePriority, incoming: CasePriority): CasePriority {
  return PRIORITY_RANK[incoming] > PRIORITY_RANK[current] ? incoming : current;
}
