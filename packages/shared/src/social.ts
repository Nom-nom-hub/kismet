/** Social layer contracts shared by the API and web app (Phase 5). */

export type OnlineStatus = 'online' | 'offline' | null;

export interface PersonSummary {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  onlineStatus: OnlineStatus;
}

export interface FriendSummary extends PersonSummary {
  friendsSince: string;
  sharedInterests: string[];
}

export interface FriendRequestItem {
  id: string;
  user: PersonSummary;
  createdAt: string;
}

export interface FriendListResponse {
  friends: FriendSummary[];
  incoming: FriendRequestItem[];
  outgoing: FriendRequestItem[];
  onlineCount: number;
}

export interface FriendSuggestion {
  user: PersonSummary;
  reasons: string[];
  sharedInterests: string[];
  mutualFriends: number;
}

export interface BlockedUser {
  user: PersonSummary;
  reason: string | null;
  createdAt: string;
}

export interface MessageReactionSummary {
  emoji: string;
  count: number;
  reactedByMe: boolean;
  userIds: string[];
}

export interface MessagePreview {
  id: string;
  senderId: string | null;
  preview: string;
  createdAt: string;
  deleted: boolean;
}

export interface ConversationSummary {
  id: string;
  peer: PersonSummary;
  lastMessage: MessagePreview | null;
  lastMessageAt: string | null;
  unreadCount: number;
  lastReadAt: string | null;
  isMuted: boolean;
}

export interface MessageDto {
  id: string;
  conversationId: string;
  senderId: string | null;
  body: string;
  kind: 'text' | 'system';
  replyToId: string | null;
  editedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
  deleted: boolean;
  reactions: MessageReactionSummary[];
  readByPeer: boolean;
  /** Echo of the sender's optimistic id, for client reconciliation. */
  clientId?: string;
}

export interface ConversationListResponse {
  conversations: ConversationSummary[];
  nextCursor: string | null;
}

export interface MessageListResponse {
  messages: MessageDto[];
  nextCursor: string | null;
}

export type NotificationType =
  | 'friend_request'
  | 'friend_accepted'
  | 'message'
  | 'room_invite'
  | 'event_reminder'
  | 'event_cancelled'
  | 'security'
  | 'moderation'
  | 'account'
  | 'system'
  | 'matchmaking_reconnect';

export interface NotificationDto {
  id: string;
  type: NotificationType;
  actor: PersonSummary | null;
  entityType: string | null;
  entityId: string | null;
  data: Record<string, unknown>;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationListResponse {
  notifications: NotificationDto[];
  unreadCount: number;
  nextCursor: string | null;
}

export type FriendStatus = 'none' | 'pending_in' | 'pending_out' | 'friends';

export interface DiscoveryPerson {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string;
  countryCode: string | null;
  timezone: string | null;
  languages: string[];
  interests: Array<{ id: string; slug: string; name: string; category: string }>;
  onlineStatus: OnlineStatus;
  friendStatus: FriendStatus;
  mutualFriends: number;
}

export interface DiscoveryPeopleResponse {
  people: DiscoveryPerson[];
  nextCursor: string | null;
}

export interface InterestCategory {
  category: string;
  interests: Array<{ id: string; slug: string; name: string; category: string }>;
}

export interface TrendingInterest {
  id: string;
  slug: string;
  name: string;
  category: string;
  memberCount: number;
}

export interface DiscoveryMetaResponse {
  categories: InterestCategory[];
  trending: TrendingInterest[];
  stats: { members: number; online: number };
}

export interface RecentlyMetItem {
  user: PersonSummary;
  matchId: string;
  metAt: string;
  friendStatus: FriendStatus;
}

export interface RecentlyMetListResponse {
  items: RecentlyMetItem[];
  showRecentlyMet: boolean;
}
