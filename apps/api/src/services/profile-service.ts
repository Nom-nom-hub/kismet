import { and, asc, desc, eq, inArray, or } from 'drizzle-orm';
import {
  ERROR_CODES,
  type InterestOption,
  type MeResponse,
  type OwnPreferences,
  type OwnProfile,
  type PublicProfile,
} from '@kismet/shared';
import {
  blocks,
  friendships,
  interests,
  profiles,
  userInterests,
  userLanguages,
  userPreferences,
  users,
  type Database,
} from '@kismet/database';
import type { UpdatePrivacyInput, UpdateProfileInput } from '@kismet/validation';
import type { AppContext, RequestMeta } from '../context.js';
import { AppError } from '../errors.js';
import { writeAudit } from './audit.js';
import { toSessionUser } from './auth-service.js';

type ProfileRow = typeof profiles.$inferSelect;
type PreferencesRow = typeof userPreferences.$inferSelect;

const ONLINE_WINDOW_MS = 5 * 60 * 1000;

function toOwnProfile(
  profile: ProfileRow,
  languages: string[],
  memberInterests: InterestOption[],
): OwnProfile {
  return {
    displayName: profile.displayName,
    bio: profile.bio,
    avatarUrl: profile.avatarUrl,
    countryCode: profile.countryCode,
    city: profile.city,
    timezone: profile.timezone,
    socialLinks: profile.socialLinks,
    visibility: profile.visibility,
    discoverable: profile.discoverable,
    showOnlineStatus: profile.showOnlineStatus,
    showRecentlyMet: profile.showRecentlyMet,
    profileCompletedAt: profile.profileCompletedAt?.toISOString() ?? null,
    languages,
    interests: memberInterests,
  };
}

function toOwnPreferences(prefs: PreferencesRow): OwnPreferences {
  return {
    theme: prefs.theme,
    locale: prefs.locale,
    dmPolicy: prefs.dmPolicy,
    friendRequestPolicy: prefs.friendRequestPolicy,
    roomInvitePolicy: prefs.roomInvitePolicy,
    allowDiscovery: prefs.allowDiscovery,
    notifyFriendRequests: prefs.notifyFriendRequests,
    notifyMessages: prefs.notifyMessages,
    notifyRoomInvites: prefs.notifyRoomInvites,
    notifyEventReminders: prefs.notifyEventReminders,
    notifyModeration: prefs.notifyModeration,
    notifySecurity: prefs.notifySecurity,
    notifyReconnects: prefs.notifyReconnects,
    notifyProductUpdates: prefs.notifyProductUpdates,
  };
}

async function loadLanguages(db: Database, userId: string): Promise<string[]> {
  const rows = await db
    .select({ code: userLanguages.languageCode, isPrimary: userLanguages.isPrimary })
    .from(userLanguages)
    .where(eq(userLanguages.userId, userId))
    .orderBy(desc(userLanguages.isPrimary), asc(userLanguages.languageCode));
  return rows.map((row) => row.code);
}

async function loadInterests(db: Database, userId: string): Promise<InterestOption[]> {
  const rows = await db
    .select({
      id: interests.id,
      slug: interests.slug,
      name: interests.name,
      description: interests.description,
      category: interests.category,
    })
    .from(userInterests)
    .innerJoin(interests, eq(userInterests.interestId, interests.id))
    .where(eq(userInterests.userId, userId))
    .orderBy(asc(interests.name));
  return rows;
}

export function createProfileService(ctx: AppContext) {
  const { db } = ctx;

  async function getMe(userId: string): Promise<MeResponse> {
    const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) throw new AppError(ERROR_CODES.NOT_FOUND, 'Account not found.');
    const [profile] = await db.select().from(profiles).where(eq(profiles.userId, userId)).limit(1);
    if (!profile) throw new AppError(ERROR_CODES.NOT_FOUND, 'Profile not found.');
    const [prefs] = await db
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, userId))
      .limit(1);
    if (!prefs) throw new AppError(ERROR_CODES.NOT_FOUND, 'Preferences not found.');
    const [languages, memberInterests] = await Promise.all([
      loadLanguages(db, userId),
      loadInterests(db, userId),
    ]);
    return {
      user: toSessionUser(user),
      profile: toOwnProfile(profile, languages, memberInterests),
      preferences: toOwnPreferences(prefs),
      onboardingComplete: profile.profileCompletedAt !== null,
    };
  }

  return {
    getMe,

    async updateProfile(
      userId: string,
      input: UpdateProfileInput,
      meta: RequestMeta,
    ): Promise<MeResponse> {
      const [current] = await db
        .select()
        .from(profiles)
        .where(eq(profiles.userId, userId))
        .limit(1);
      if (!current) throw new AppError(ERROR_CODES.NOT_FOUND, 'Profile not found.');

      if (input.interests !== undefined && input.interests.length > 0) {
        const uniqueIds = [...new Set(input.interests)];
        const found = await db
          .select({ id: interests.id })
          .from(interests)
          .where(and(inArray(interests.id, uniqueIds), eq(interests.isActive, true)));
        if (found.length !== uniqueIds.length) {
          throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'The request contains invalid input.', [
            { path: 'interests', message: 'One or more selected interests do not exist' },
          ]);
        }
      }

      const now = new Date();
      await db.transaction(async (tx) => {
        const profileChanges: Partial<typeof profiles.$inferInsert> = { updatedAt: now };
        if (input.displayName !== undefined) profileChanges.displayName = input.displayName;
        if (input.bio !== undefined) profileChanges.bio = input.bio;
        if (input.countryCode !== undefined) profileChanges.countryCode = input.countryCode;
        if (input.city !== undefined) profileChanges.city = input.city;
        if (input.timezone !== undefined) profileChanges.timezone = input.timezone;
        if (input.socialLinks !== undefined) profileChanges.socialLinks = input.socialLinks;
        await tx.update(profiles).set(profileChanges).where(eq(profiles.userId, userId));

        if (input.languages !== undefined) {
          const codes = [...new Set(input.languages)];
          await tx.delete(userLanguages).where(eq(userLanguages.userId, userId));
          if (codes.length > 0) {
            await tx.insert(userLanguages).values(
              codes.map((code, index) => ({
                userId,
                languageCode: code,
                isPrimary: index === 0,
              })),
            );
          }
        }

        if (input.interests !== undefined) {
          const ids = [...new Set(input.interests)];
          await tx.delete(userInterests).where(eq(userInterests.userId, userId));
          if (ids.length > 0) {
            await tx
              .insert(userInterests)
              .values(ids.map((interestId) => ({ userId, interestId })));
          }
        }
      });

      // Onboarding is complete once the member has a display name, one interest and one language.
      const [profile] = await db
        .select()
        .from(profiles)
        .where(eq(profiles.userId, userId))
        .limit(1);
      if (profile && !profile.profileCompletedAt) {
        const [languages, memberInterests] = await Promise.all([
          loadLanguages(db, userId),
          loadInterests(db, userId),
        ]);
        if (profile.displayName.length >= 2 && languages.length > 0 && memberInterests.length > 0) {
          await db
            .update(profiles)
            .set({ profileCompletedAt: now, updatedAt: now })
            .where(eq(profiles.userId, userId));
        }
      }

      await writeAudit(db, {
        actorId: userId,
        action: 'profile.updated',
        entityType: 'profile',
        entityId: userId,
        ipHash: meta.ipHash,
        userAgent: meta.userAgent,
        metadata: { fields: Object.keys(input) },
      });
      return getMe(userId);
    },

    async updatePrivacy(
      userId: string,
      input: UpdatePrivacyInput,
      meta: RequestMeta,
    ): Promise<MeResponse> {
      const now = new Date();
      await db.transaction(async (tx) => {
        const profileChanges: Partial<typeof profiles.$inferInsert> = { updatedAt: now };
        if (input.visibility !== undefined) profileChanges.visibility = input.visibility;
        if (input.discoverable !== undefined) profileChanges.discoverable = input.discoverable;
        if (input.showOnlineStatus !== undefined) {
          profileChanges.showOnlineStatus = input.showOnlineStatus;
        }
        if (input.showRecentlyMet !== undefined) {
          profileChanges.showRecentlyMet = input.showRecentlyMet;
        }
        await tx.update(profiles).set(profileChanges).where(eq(profiles.userId, userId));

        const prefChanges: Partial<typeof userPreferences.$inferInsert> = { updatedAt: now };
        if (input.dmPolicy !== undefined) prefChanges.dmPolicy = input.dmPolicy;
        if (input.friendRequestPolicy !== undefined) {
          prefChanges.friendRequestPolicy = input.friendRequestPolicy;
        }
        if (input.roomInvitePolicy !== undefined) {
          prefChanges.roomInvitePolicy = input.roomInvitePolicy;
        }
        if (input.allowDiscovery !== undefined) prefChanges.allowDiscovery = input.allowDiscovery;
        await tx.update(userPreferences).set(prefChanges).where(eq(userPreferences.userId, userId));
      });
      await writeAudit(db, {
        actorId: userId,
        action: 'privacy.updated',
        entityType: 'profile',
        entityId: userId,
        ipHash: meta.ipHash,
        userAgent: meta.userAgent,
        metadata: { fields: Object.keys(input) },
      });
      return getMe(userId);
    },

    async setAvatar(
      userId: string,
      avatarUrl: string | null,
      meta: RequestMeta,
    ): Promise<MeResponse> {
      await db
        .update(profiles)
        .set({ avatarUrl, updatedAt: new Date() })
        .where(eq(profiles.userId, userId));
      await writeAudit(db, {
        actorId: userId,
        action: avatarUrl ? 'profile.avatar_updated' : 'profile.avatar_removed',
        entityType: 'profile',
        entityId: userId,
        ipHash: meta.ipHash,
        userAgent: meta.userAgent,
      });
      return getMe(userId);
    },

    async listInterests(): Promise<InterestOption[]> {
      return db
        .select({
          id: interests.id,
          slug: interests.slug,
          name: interests.name,
          description: interests.description,
          category: interests.category,
        })
        .from(interests)
        .where(eq(interests.isActive, true))
        .orderBy(asc(interests.name));
    },

    /**
     * Public profile view. Applies visibility, block and online-status rules and
     * returns only the fields a viewer is allowed to see. Never includes email,
     * date of birth, preferences or account status.
     */
    async getPublicProfile(username: string, viewerId: string | null): Promise<PublicProfile> {
      const [row] = await db
        .select({ user: users, profile: profiles })
        .from(users)
        .innerJoin(profiles, eq(profiles.userId, users.id))
        .where(eq(users.username, username))
        .limit(1);
      if (!row || row.user.status !== 'active' || row.user.deletedAt) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Profile not found.');
      }
      const { user, profile } = row;
      const isSelf = viewerId === user.id;

      if (!isSelf) {
        if (viewerId) {
          const blocked = await db
            .select({ blockerId: blocks.blockerId })
            .from(blocks)
            .where(
              or(
                and(eq(blocks.blockerId, viewerId), eq(blocks.blockedId, user.id)),
                and(eq(blocks.blockerId, user.id), eq(blocks.blockedId, viewerId)),
              ),
            )
            .limit(1);
          if (blocked.length > 0) {
            throw new AppError(ERROR_CODES.NOT_FOUND, 'Profile not found.');
          }
        }
        if (profile.visibility === 'private') {
          throw new AppError(ERROR_CODES.NOT_FOUND, 'Profile not found.');
        }
        if (profile.visibility === 'members' && !viewerId) {
          throw new AppError(ERROR_CODES.NOT_FOUND, 'Profile not found.');
        }
        if (profile.visibility === 'friends') {
          if (!viewerId) throw new AppError(ERROR_CODES.NOT_FOUND, 'Profile not found.');
          const friendship = await db
            .select({ id: friendships.id })
            .from(friendships)
            .where(
              and(
                eq(friendships.status, 'accepted'),
                or(
                  and(eq(friendships.requesterId, viewerId), eq(friendships.addresseeId, user.id)),
                  and(eq(friendships.requesterId, user.id), eq(friendships.addresseeId, viewerId)),
                ),
              ),
            )
            .limit(1);
          if (friendship.length === 0) {
            throw new AppError(ERROR_CODES.NOT_FOUND, 'Profile not found.');
          }
        }
      }

      const [languages, memberInterests] = await Promise.all([
        loadLanguages(db, user.id),
        loadInterests(db, user.id),
      ]);

      // Phase 9: mutual-interest signal for signed-in viewers of other profiles.
      let sharedInterests: InterestOption[] = [];
      if (viewerId && !isSelf) {
        const viewerRows = await db
          .select({ interestId: userInterests.interestId })
          .from(userInterests)
          .where(eq(userInterests.userId, viewerId));
        const viewerSet = new Set(viewerRows.map((row) => row.interestId));
        sharedInterests = memberInterests.filter((interest) => viewerSet.has(interest.id));
      }

      let onlineStatus: 'online' | 'offline' | null = null;
      if (profile.showOnlineStatus && (viewerId || isSelf)) {
        const lastActive = user.lastActiveAt?.getTime() ?? 0;
        onlineStatus = Date.now() - lastActive <= ONLINE_WINDOW_MS ? 'online' : 'offline';
      }

      return {
        id: user.id,
        username: user.username,
        displayName: profile.displayName,
        bio: profile.bio,
        avatarUrl: profile.avatarUrl,
        countryCode: profile.countryCode,
        city: profile.city,
        socialLinks: profile.socialLinks,
        languages,
        interests: memberInterests,
        sharedInterests,
        memberSince: user.createdAt.toISOString(),
        onlineStatus,
        visibility: profile.visibility,
      };
    },
  };
}

export type ProfileService = ReturnType<typeof createProfileService>;
