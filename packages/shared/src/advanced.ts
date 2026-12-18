/** Phase 9 advanced product layer contracts shared by the API and web app. */
import type { InterestOption } from './identity.js';
import type { PersonSummary } from './social.js';

export const CIRCLE_LIMITS = {
  nameMin: 2,
  nameMax: 60,
  descriptionMax: 500,
  minMembers: 3,
  defaultMaxMembers: 12,
  maxMembers: 25,
  maxTags: 6,
  postMax: 2000,
  replyMax: 1000,
  requestMessageMax: 300,
  feedLimit: 30,
} as const;

export type CircleJoinPolicy = 'open' | 'request' | 'invite';
export type CircleRole = 'owner' | 'moderator' | 'member';
export type CircleStatus = 'active' | 'closed';
export type CircleJoinRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
export type CircleInvitationStatus = 'pending' | 'accepted' | 'declined' | 'revoked';

export interface CircleMemberDto {
  user: PersonSummary;
  role: CircleRole;
  joinedAt: string;
}

export interface CircleJoinRequestDto {
  id: string;
  user: PersonSummary;
  message: string | null;
  createdAt: string;
}

export interface CircleInvitationDto {
  id: string;
  circle: { id: string; name: string; description: string; joinPolicy: CircleJoinPolicy };
  inviter: PersonSummary | null;
  createdAt: string;
}

export interface CircleLinkedRoom {
  id: string;
  name: string;
  description: string;
  visibility: string;
  status: string;
}

export interface CircleLinkedEvent {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  status: string;
}

export interface CircleSummary {
  id: string;
  name: string;
  description: string;
  joinPolicy: CircleJoinPolicy;
  maxMembers: number;
  discoverable: boolean;
  status: CircleStatus;
  tags: string[];
  owner: PersonSummary | null;
  memberCount: number;
  isMember: boolean;
  myRole: CircleRole | null;
  hasPendingRequest: boolean;
  createdAt: string;
}

export interface CircleDetail extends CircleSummary {
  members: CircleMemberDto[];
  pendingRequests: CircleJoinRequestDto[];
  linkedRooms: CircleLinkedRoom[];
  linkedEvents: CircleLinkedEvent[];
  canManage: boolean;
}

export interface CircleListResponse {
  circles: CircleSummary[];
  nextCursor: string | null;
}

export interface MyCirclesResponse {
  circles: CircleSummary[];
  invitations: CircleInvitationDto[];
}

export interface CirclePostReplyDto {
  id: string;
  author: PersonSummary | null;
  body: string;
  createdAt: string;
}

export interface CirclePostDto {
  id: string;
  author: PersonSummary | null;
  body: string;
  createdAt: string;
  replies: CirclePostReplyDto[];
}

export interface CirclePostsResponse {
  posts: CirclePostDto[];
  nextCursor: string | null;
}

// --- Interest discovery ----------------------------------------------------

export interface InterestDiscoveryItem {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  memberCount: number;
  roomCount: number;
}

export interface InterestDiscoveryResponse {
  interests: InterestDiscoveryItem[];
}

export interface InterestPerson {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string;
  onlineStatus: PersonSummary['onlineStatus'];
  sharedInterests: string[];
}

export interface InterestRoom {
  id: string;
  name: string;
  description: string;
  category: string | null;
  interests: string[];
  visibility: string;
  status: string;
  memberCount: number;
}

export interface InterestDetailResponse {
  interest: InterestDiscoveryItem;
  people: InterestPerson[];
  rooms: InterestRoom[];
  circles: CircleSummary[];
}

export interface InterestSuggestionsResponse {
  people: InterestPerson[];
  rooms: InterestRoom[];
  myInterests: string[];
}

// --- Reputation ------------------------------------------------------------

export type ReputationKind =
  'conversation_completed' | 'positive_feedback' | 'good_standing' | 'helpful_report';

/** Exact, positive-only reputation rules. No rule ever subtracts points. */
export const REPUTATION_RULES = {
  conversationCompleted: {
    kind: 'conversation_completed',
    label: 'Completed good conversations',
    description: 'A 1:1 matchmaking call you both accepted and stayed in for at least 60 seconds.',
    points: 2,
  },
  positiveFeedback: {
    kind: 'positive_feedback',
    label: 'Positive post-call feedback',
    description: 'Someone marked your conversation as helpful after a call.',
    points: 2,
  },
  goodStanding: {
    kind: 'good_standing',
    label: 'Good standing over time',
    description:
      'One point for each 30-day period of an active account with no active restriction, up to 12 periods.',
    points: 1,
    periodDays: 30,
    maxPeriods: 12,
  },
  helpfulReport: {
    kind: 'helpful_report',
    label: 'Helpful reports',
    description:
      'A safety report you sent that led to a moderation action. Reporting is never required.',
    points: 2,
  },
} as const;

/** Reference cap used only to normalise reputation for opt-in advanced matching. */
export const REPUTATION_SCORE_CAP = 20;
export const GOOD_CONVERSATION_MIN_SECONDS = 60;

export interface ReputationRule {
  kind: ReputationKind;
  label: string;
  description: string;
  points: number;
}

export interface ReputationBreakdownItem extends ReputationRule {
  count: number;
  earned: number;
}

export type BadgeKey = 'first_conversation' | 'kind_voice' | 'steady_member' | 'helpful_neighbor';

export interface BadgeDefinition {
  key: BadgeKey;
  label: string;
  description: string;
  kind: ReputationKind;
  threshold: number;
}

/** Badges are derived only from positive participation events. */
export const BADGE_CATALOG: readonly BadgeDefinition[] = [
  {
    key: 'first_conversation',
    label: 'First good conversation',
    description: 'Completed a 1:1 conversation of at least one minute.',
    kind: 'conversation_completed',
    threshold: 1,
  },
  {
    key: 'kind_voice',
    label: 'Kind voice',
    description: 'Received positive feedback after a call.',
    kind: 'positive_feedback',
    threshold: 1,
  },
  {
    key: 'steady_member',
    label: 'Steady member',
    description: 'Three months of good standing.',
    kind: 'good_standing',
    threshold: 3,
  },
  {
    key: 'helpful_neighbor',
    label: 'Helpful neighbour',
    description: 'Sent a report that helped moderators take action.',
    kind: 'helpful_report',
    threshold: 1,
  },
];

export interface MemberBadge extends BadgeDefinition {
  earnedAt: string;
}

export interface ReputationSummary {
  totalPoints: number;
  breakdown: ReputationBreakdownItem[];
  badges: MemberBadge[];
  rules: ReputationRule[];
  note: string;
}

export interface RateableMatch {
  matchId: string;
  peer: PersonSummary;
  endedAt: string;
  durationSeconds: number;
  rated: boolean;
  helpful: boolean | null;
}

export interface RateableMatchesResponse {
  matches: RateableMatch[];
}

// --- Prompts / icebreakers -------------------------------------------------

export type PromptDepth = 'light' | 'medium' | 'deep';

export interface PromptDto {
  id: string;
  text: string;
  depth: PromptDepth;
  position: number;
}

export interface PromptDeckDto {
  id: string;
  slug: string;
  title: string;
  description: string;
  prompts: PromptDto[];
}

export interface PromptDecksResponse {
  decks: PromptDeckDto[];
}

export interface DailyPromptResponse {
  date: string;
  deckTitle: string;
  prompt: PromptDto;
}

export interface ConversationPreferencesDto {
  enabled: boolean;
  topics: string[];
  depth: PromptDepth;
}

// --- Community activities --------------------------------------------------

export type CommunityActivityKind =
  'themed_room' | 'group_activity' | 'language_exchange' | 'event';

export interface CommunityActivityDto {
  id: string;
  slug: string;
  title: string;
  description: string;
  kind: CommunityActivityKind;
  interestSlug: string | null;
  languageCode: string | null;
  ctaPath: string;
  favorited: boolean;
  favoriteCount: number;
}

export interface CommunityActivityListResponse {
  activities: CommunityActivityDto[];
}

export interface DailyActivityResponse {
  date: string;
  activity: CommunityActivityDto;
}

export interface LanguageExchangePreferenceDto {
  enabled: boolean;
  nativeLanguage: string | null;
  learningLanguage: string | null;
}

// --- Advanced matching preference ------------------------------------------

export interface AdvancedMatchingPreferenceDto {
  enabled: boolean;
  weights: { compatibility: number; reputation: number; sharedInterests: number };
  fifoWindow: number;
  reputationScoreCap: number;
  note: string;
}

export interface PublicProfileWithSignals {
  sharedInterests?: InterestOption[];
}
