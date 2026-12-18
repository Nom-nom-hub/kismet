import { count, eq } from 'drizzle-orm';
import { hashPassword } from '@kismet/auth';
import { directConversationKey } from '@kismet/messaging';
import { createDatabasePool, createDb } from './index.js';
import { formatDatabaseError } from './error-format.js';
import { defaultServerEnv } from './cli-env.js';
import type { Database, DatabasePool } from './index.js';
import * as s from './schema/index.js';

/**
 * Deterministic ids make the seed idempotent: running it again adds nothing.
 * Demo accounts use a clearly labelled local password and must never exist in production.
 */
export const SEED_IDS = {
  users: {
    mira: '00000000-0000-4000-8000-000000000001',
    noah: '00000000-0000-4000-8000-000000000002',
    kai: '00000000-0000-4000-8000-000000000003',
    moderator: '00000000-0000-4000-8000-000000000004',
    admin: '00000000-0000-4000-8000-000000000005',
  },
  community: '10000000-0000-4000-8000-000000000001',
  room: '20000000-0000-4000-8000-000000000001',
  event: '30000000-0000-4000-8000-000000000001',
  conversation: '40000000-0000-4000-8000-000000000001',
  messages: {
    first: '50000000-0000-4000-8000-000000000001',
    second: '50000000-0000-4000-8000-000000000002',
    third: '50000000-0000-4000-8000-000000000003',
  },
  report: '60000000-0000-4000-8000-000000000001',
  case: '70000000-0000-4000-8000-000000000001',
  notification: '80000000-0000-4000-8000-000000000001',
  match: '90000000-0000-4000-8000-000000000001',
} as const;

const INTERESTS = [
  {
    slug: 'music',
    name: 'Music',
    category: 'arts',
    description: 'Discovering artists, playlists and live shows.',
  },
  {
    slug: 'film',
    name: 'Film',
    category: 'arts',
    description: 'Cinema, series and weekend watch parties.',
  },
  {
    slug: 'travel',
    name: 'Travel',
    category: 'lifestyle',
    description: 'Places to go and stories from the road.',
  },
  {
    slug: 'cooking',
    name: 'Cooking',
    category: 'lifestyle',
    description: 'Recipes, kitchens and shared meals.',
  },
  {
    slug: 'gaming',
    name: 'Gaming',
    category: 'culture',
    description: 'Co-op nights, indies and esports.',
  },
  {
    slug: 'books',
    name: 'Books',
    category: 'arts',
    description: 'Fiction, non-fiction and reading circles.',
  },
  {
    slug: 'fitness',
    name: 'Fitness',
    category: 'lifestyle',
    description: 'Running, climbing, yoga and more.',
  },
  {
    slug: 'art',
    name: 'Art',
    category: 'arts',
    description: 'Drawing, painting, design and museums.',
  },
  {
    slug: 'technology',
    name: 'Technology',
    category: 'tech',
    description: 'Software, hardware and the future.',
  },
  {
    slug: 'photography',
    name: 'Photography',
    category: 'arts',
    description: 'Cameras, street shots and darkrooms.',
  },
  {
    slug: 'nature',
    name: 'Nature',
    category: 'outdoors',
    description: 'Hiking, camping and the outdoors.',
  },
  {
    slug: 'languages',
    name: 'Languages',
    category: 'culture',
    description: 'Practising and swapping languages.',
  },
  {
    slug: 'comedy',
    name: 'Comedy',
    category: 'culture',
    description: 'Stand-up, improv and sketches.',
  },
  {
    slug: 'science',
    name: 'Science',
    category: 'tech',
    description: 'Space, biology and how things work.',
  },
  {
    slug: 'fashion',
    name: 'Fashion',
    category: 'lifestyle',
    description: 'Style, thrifting and sustainable wardrobes.',
  },
  {
    slug: 'sports',
    name: 'Sports',
    category: 'lifestyle',
    description: 'Watching, playing and talking sport.',
  },
] as const;

export interface SeedSummary {
  users: number;
  interests: number;
  communities: number;
  rooms: number;
  events: number;
  conversations: number;
  messages: number;
  reports: number;
}

export interface SeedOptions {
  demoPassword?: string;
  /** Staff demo accounts are seeded only when this is true (never in production). */
  includeStaff?: boolean;
}

/** Staff demo accounts exist only outside production, even if demo data seeding is overridden. */
export function isStaffSeedAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV !== 'production';
}

export async function seedDatabase(db: Database, options: SeedOptions = {}): Promise<SeedSummary> {
  const demoPassword =
    options.demoPassword ?? process.env.SEED_DEMO_PASSWORD ?? 'kismet-demo-password';
  const passwordHash = await hashPassword(demoPassword);
  const ids = SEED_IDS;
  const includeStaff =
    (options.includeStaff ?? true) && isStaffSeedAllowed() && process.env.NODE_ENV !== 'production';

  await db
    .insert(s.interests)
    .values(INTERESTS.map((interest) => ({ ...interest })))
    .onConflictDoNothing();
  const interestRows = await db.select().from(s.interests);
  const interestId = (slug: string): string => {
    const row = interestRows.find((interest) => interest.slug === slug);
    if (!row) throw new Error(`Seed interest missing: ${slug}`);
    return row.id;
  };

  await db
    .insert(s.users)
    .values([
      {
        id: ids.users.mira,
        email: 'mira@kismet.local',
        username: 'mira',
        passwordHash,
        dateOfBirth: '1994-04-12',
        emailVerifiedAt: new Date('2026-01-05T10:00:00Z'),
      },
      {
        id: ids.users.noah,
        email: 'noah@kismet.local',
        username: 'noah',
        passwordHash,
        dateOfBirth: '1991-09-30',
        emailVerifiedAt: new Date('2026-01-06T10:00:00Z'),
      },
      {
        id: ids.users.kai,
        email: 'kai@kismet.local',
        username: 'kai',
        passwordHash,
        dateOfBirth: '1998-02-17',
        emailVerifiedAt: new Date('2026-01-07T10:00:00Z'),
      },
      ...(includeStaff
        ? [
            {
              id: ids.users.moderator,
              email: 'moderator@kismet.local',
              username: 'moderator',
              passwordHash,
              role: 'moderator' as const,
              dateOfBirth: '1992-03-08',
              emailVerifiedAt: new Date('2026-01-08T10:00:00Z'),
            },
            {
              id: ids.users.admin,
              email: 'admin@kismet.local',
              username: 'admin',
              passwordHash,
              role: 'admin' as const,
              dateOfBirth: '1990-07-21',
              emailVerifiedAt: new Date('2026-01-09T10:00:00Z'),
            },
          ]
        : []),
    ])
    .onConflictDoNothing();

  await db
    .insert(s.profiles)
    .values([
      {
        userId: ids.users.mira,
        displayName: 'Mira Lane',
        bio: 'Film club regular. Always looking for a new record shop.',
        countryCode: 'PT',
        city: 'Lisbon',
        timezone: 'Europe/Lisbon',
        socialLinks: [{ label: 'Letterboxd', url: 'https://example.com/mira' }],
      },
      {
        userId: ids.users.noah,
        displayName: 'Noah Kim',
        bio: 'Makes too much pasta, plays chess badly, loves a good documentary.',
        countryCode: 'PT',
        city: 'Porto',
        timezone: 'Europe/Lisbon',
      },
      {
        userId: ids.users.kai,
        displayName: 'Kai Sato',
        bio: 'Language exchange, photography walks and old movies.',
        countryCode: 'JP',
        city: 'Osaka',
        timezone: 'Asia/Tokyo',
      },
      ...(includeStaff
        ? [
            {
              userId: ids.users.moderator,
              displayName: 'Morgan Reed',
              bio: 'Kismet moderation team (local demo account).',
              countryCode: 'PT',
              city: 'Lisbon',
              timezone: 'Europe/Lisbon',
            },
            {
              userId: ids.users.admin,
              displayName: 'Avery Stone',
              bio: 'Kismet operations admin (local demo account).',
              countryCode: 'PT',
              city: 'Lisbon',
              timezone: 'Europe/Lisbon',
            },
          ]
        : []),
    ])
    .onConflictDoNothing();

  await db
    .insert(s.userLanguages)
    .values([
      { userId: ids.users.mira, languageCode: 'en', isPrimary: true },
      { userId: ids.users.mira, languageCode: 'es' },
      { userId: ids.users.noah, languageCode: 'en', isPrimary: true },
      { userId: ids.users.noah, languageCode: 'fr' },
      { userId: ids.users.kai, languageCode: 'ja', isPrimary: true },
      { userId: ids.users.kai, languageCode: 'en' },
    ])
    .onConflictDoNothing();

  await db
    .insert(s.userPreferences)
    .values([
      { userId: ids.users.mira },
      { userId: ids.users.noah },
      { userId: ids.users.kai },
      ...(includeStaff ? [{ userId: ids.users.moderator }, { userId: ids.users.admin }] : []),
    ])
    .onConflictDoNothing();

  await db
    .insert(s.matchmakingPreferences)
    .values([
      { userId: ids.users.mira, regionPreference: 'any' },
      { userId: ids.users.noah, regionPreference: 'any' },
      { userId: ids.users.kai, regionPreference: 'any' },
      ...(includeStaff
        ? [
            { userId: ids.users.moderator, regionPreference: 'any' as const },
            { userId: ids.users.admin, regionPreference: 'any' as const },
          ]
        : []),
    ])
    .onConflictDoNothing();

  await db
    .insert(s.userInterests)
    .values([
      { userId: ids.users.mira, interestId: interestId('film') },
      { userId: ids.users.mira, interestId: interestId('music') },
      { userId: ids.users.mira, interestId: interestId('cooking') },
      { userId: ids.users.noah, interestId: interestId('film') },
      { userId: ids.users.noah, interestId: interestId('music') },
      { userId: ids.users.noah, interestId: interestId('gaming') },
      { userId: ids.users.kai, interestId: interestId('photography') },
      { userId: ids.users.kai, interestId: interestId('languages') },
      { userId: ids.users.kai, interestId: interestId('books') },
    ])
    .onConflictDoNothing();

  await db
    .insert(s.friendships)
    .values([
      {
        id: 'a0000000-0000-4000-8000-000000000001',
        requesterId: ids.users.mira,
        addresseeId: ids.users.noah,
        status: 'accepted',
        respondedAt: new Date('2026-01-10T12:00:00Z'),
      },
      {
        id: 'a0000000-0000-4000-8000-000000000002',
        requesterId: ids.users.kai,
        addresseeId: ids.users.mira,
        status: 'pending',
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(s.matches)
    .values({
      id: ids.match,
      userAId: ids.users.mira,
      userBId: ids.users.noah,
      kind: 'random',
      status: 'ended',
      endedAt: new Date('2026-01-10T11:42:00Z'),
      startedAt: new Date('2026-01-10T11:30:00Z'),
      endedReason: 'completed',
    })
    .onConflictDoNothing();

  await db
    .insert(s.communities)
    .values({
      id: ids.community,
      ownerId: ids.users.mira,
      name: 'Slow Mornings',
      slug: 'slow-mornings',
      description: 'Coffee, films and quiet conversation for people who like to take their time.',
      category: 'lifestyle',
      tags: ['coffee', 'film', 'slow-living'],
    })
    .onConflictDoNothing();

  await db
    .insert(s.communityMembers)
    .values([
      { communityId: ids.community, userId: ids.users.mira, role: 'owner' },
      { communityId: ids.community, userId: ids.users.noah, role: 'member' },
      { communityId: ids.community, userId: ids.users.kai, role: 'member' },
    ])
    .onConflictDoNothing();

  const eventStart = new Date(Date.now() + 2 * 24 * 3600 * 1000);
  eventStart.setUTCMinutes(0, 0, 0);
  const eventEnd = new Date(eventStart.getTime() + 2 * 3600 * 1000);

  await db
    .insert(s.rooms)
    .values({
      id: ids.room,
      communityId: ids.community,
      ownerId: ids.users.mira,
      hostId: ids.users.mira,
      name: 'Sunday Film Club',
      slug: 'sunday-film-club',
      description: 'Pick a film, watch a few scenes together and talk about them after.',
      visibility: 'public',
      kind: 'community',
      status: 'scheduled',
      capacity: 20,
      scheduledStartAt: eventStart,
      scheduledEndAt: eventEnd,
      tags: ['film', 'weekend'],
    })
    .onConflictDoNothing();

  await db
    .insert(s.roomMemberships)
    .values([
      {
        roomId: ids.room,
        userId: ids.users.mira,
        role: 'host',
        status: 'joined',
        joinedAt: eventStart,
      },
      { roomId: ids.room, userId: ids.users.noah, role: 'participant', status: 'invited' },
    ])
    .onConflictDoNothing();

  await db
    .insert(s.events)
    .values({
      id: ids.event,
      communityId: ids.community,
      roomId: ids.room,
      createdById: ids.users.mira,
      title: 'Sunday Film Club: First Watch',
      description: 'A relaxed watch-along in the Sunday Film Club room. Cameras optional.',
      startsAt: eventStart,
      endsAt: eventEnd,
      timezone: 'UTC',
      visibility: 'public',
      status: 'scheduled',
      capacity: 20,
    })
    .onConflictDoNothing();

  await db
    .insert(s.eventRsvps)
    .values([
      { eventId: ids.event, userId: ids.users.mira, status: 'going' },
      { eventId: ids.event, userId: ids.users.noah, status: 'interested' },
    ])
    .onConflictDoNothing();

  await db
    .insert(s.conversations)
    .values({
      id: ids.conversation,
      kind: 'direct',
      directKey: directConversationKey(ids.users.mira, ids.users.noah),
      createdById: ids.users.mira,
      lastMessageAt: new Date('2026-01-10T13:05:00Z'),
    })
    .onConflictDoNothing();

  await db
    .insert(s.conversationParticipants)
    .values([
      {
        conversationId: ids.conversation,
        userId: ids.users.mira,
        lastReadAt: new Date('2026-01-10T13:06:00Z'),
      },
      {
        conversationId: ids.conversation,
        userId: ids.users.noah,
        lastReadAt: new Date('2026-01-10T12:50:00Z'),
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(s.messages)
    .values([
      {
        id: ids.messages.first,
        conversationId: ids.conversation,
        senderId: ids.users.mira,
        body: 'That was a great chat earlier. Sending you the film list!',
        createdAt: new Date('2026-01-10T13:00:00Z'),
      },
      {
        id: ids.messages.second,
        conversationId: ids.conversation,
        senderId: ids.users.noah,
        body: 'Please do. I still cannot believe you had not seen it.',
        createdAt: new Date('2026-01-10T13:02:00Z'),
      },
      {
        id: ids.messages.third,
        conversationId: ids.conversation,
        senderId: ids.users.mira,
        body: 'Sunday Film Club is the perfect excuse. Join the room?',
        createdAt: new Date('2026-01-10T13:05:00Z'),
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(s.messageReactions)
    .values({
      messageId: ids.messages.first,
      userId: ids.users.noah,
      emoji: '🔥',
    })
    .onConflictDoNothing();

  await db
    .insert(s.notifications)
    .values({
      id: ids.notification,
      userId: ids.users.noah,
      type: 'event_reminder',
      entityType: 'event',
      entityId: ids.event,
      data: { eventTitle: 'Sunday Film Club: First Watch' },
    })
    .onConflictDoNothing();

  await db
    .insert(s.moderationCases)
    .values({
      id: ids.case,
      subjectUserId: ids.users.noah,
      status: 'open',
      priority: 'medium',
      summary: 'Demo case: possible spam in a direct message.',
    })
    .onConflictDoNothing();

  await db
    .insert(s.reports)
    .values({
      id: ids.report,
      reporterId: ids.users.kai,
      reportedUserId: ids.users.noah,
      category: 'spam',
      description: 'Sent the same link several times in a row.',
      priority: 'medium',
      contextType: 'message',
      contextId: ids.messages.second,
      caseId: ids.case,
    })
    .onConflictDoNothing();

  await db
    .insert(s.auditLogs)
    .values({
      actorId: ids.users.mira,
      actorRole: 'member',
      action: 'seed.demo_data',
      entityType: 'system',
      entityId: 'seed',
      metadata: { note: 'Local development seed' },
    })
    .onConflictDoNothing();

  const [
    usersCount,
    interestsCount,
    communitiesCount,
    roomsCount,
    eventsCount,
    conversationsCount,
    messagesCount,
    reportsCount,
  ] = await Promise.all([
    db.select({ value: count() }).from(s.users),
    db.select({ value: count() }).from(s.interests),
    db.select({ value: count() }).from(s.communities),
    db.select({ value: count() }).from(s.rooms),
    db.select({ value: count() }).from(s.events),
    db.select({ value: count() }).from(s.conversations),
    db.select({ value: count() }).from(s.messages),
    db.select({ value: count() }).from(s.reports),
  ]);

  return {
    users: usersCount[0]?.value ?? 0,
    interests: interestsCount[0]?.value ?? 0,
    communities: communitiesCount[0]?.value ?? 0,
    rooms: roomsCount[0]?.value ?? 0,
    events: eventsCount[0]?.value ?? 0,
    conversations: conversationsCount[0]?.value ?? 0,
    messages: messagesCount[0]?.value ?? 0,
    reports: reportsCount[0]?.value ?? 0,
  };
}

/** True when the demo user exists (used to keep the CLI honest about re-runs). */
export async function seedUserExists(db: Database, userId: string): Promise<boolean> {
  const rows = await db
    .select({ id: s.users.id })
    .from(s.users)
    .where(eq(s.users.id, userId))
    .limit(1);
  return rows.length > 0;
}

async function main(): Promise<void> {
  const env = defaultServerEnv();
  if (env.NODE_ENV === 'production' && env.SEED_ALLOW_PRODUCTION !== 'true') {
    throw new Error(
      'Refusing to seed demo data in production. Set SEED_ALLOW_PRODUCTION=true to override.',
    );
  }
  const connectionString = env.DATABASE_URL ?? env.DATABASE_URL_HOST;
  if (!connectionString) {
    throw new Error('DATABASE_URL (or DATABASE_URL_HOST) must be set to run the seed.');
  }
  const pool: DatabasePool = createDatabasePool({ connectionString, max: 2 });
  try {
    const db = createDb(pool);
    const summary = await seedDatabase(db, {
      demoPassword: env.SEED_DEMO_PASSWORD,
      includeStaff: env.NODE_ENV !== 'production',
    });
    console.info('[seed] Done. Row counts:', JSON.stringify(summary));
    console.info(
      '[seed] Demo login: mira@kismet.local / noah@kismet.local / kai@kismet.local; staff (non-production only): moderator@kismet.local / admin@kismet.local',
    );
    console.info('[seed] Demo password comes from SEED_DEMO_PASSWORD (local development only).');
  } finally {
    await pool.end();
  }
}

const isCliEntry = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isCliEntry) {
  main().catch((error: unknown) => {
    console.error(`[seed] Failed:\n${formatDatabaseError(error)}`);
    process.exitCode = 1;
  });
}
