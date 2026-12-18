import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import {
  checkDatabaseHealth,
  createDatabasePool,
  createDb,
  type Database,
  type DatabasePool,
} from '../index.js';
import * as s from '../schema/index.js';
import { runMigrations } from '../migrator.js';
import { SEED_IDS, isStaffSeedAllowed, seedDatabase } from '../seed.js';
import { startEmbeddedDatabase, type EmbeddedDatabase } from '../testing.js';

let embedded: EmbeddedDatabase;
let pool: DatabasePool;
let db: Database;

/** Unwraps the pg error code whether Drizzle wraps it or not. */
function pgErrorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const direct = (error as { code?: unknown }).code;
  if (typeof direct === 'string') return direct;
  const cause = (error as { cause?: unknown }).cause;
  if (typeof cause === 'object' && cause !== null) {
    const code = (cause as { code?: unknown }).code;
    if (typeof code === 'string') return code;
  }
  return undefined;
}

async function expectPgError(action: Promise<unknown>, code: string): Promise<void> {
  try {
    await action;
  } catch (error) {
    expect(pgErrorCode(error)).toBe(code);
    return;
  }
  throw new Error(`Expected PostgreSQL error ${code}, but the statement succeeded`);
}

beforeAll(async () => {
  embedded = await startEmbeddedDatabase();
  pool = createDatabasePool({ connectionString: embedded.connectionString, max: 4 });
  await runMigrations(pool);
  db = createDb(pool);
}, 120_000);

afterAll(async () => {
  await pool.end();
  await embedded.stop();
}, 60_000);

describe('migrations', () => {
  it('create every table the directive requires', async () => {
    const result = await pool.query<{ table_name: string }>(
      "select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'",
    );
    const tables = result.rows.map((row) => row.table_name);
    expect(tables).toHaveLength(57);
    expect(tables).toEqual(
      expect.arrayContaining([
        'users',
        'profiles',
        'devices',
        'sessions',
        'calls',
        'interests',
        'user_interests',
        'matches',
        'matchmaking_preferences',
        'matchmaking_queue',
        'matchmaking_skips',
        'conversations',
        'conversation_participants',
        'messages',
        'message_reactions',
        'friendships',
        'blocks',
        'recently_met',
        'reports',
        'moderation_cases',
        'moderation_actions',
        'rooms',
        'room_memberships',
        'room_invitations',
        'room_bans',
        'room_join_requests',
        'communities',
        'community_members',
        'events',
        'event_rsvps',
        'notifications',
        'user_preferences',
        'account_restrictions',
        'audit_logs',
        'appeals',
        'age_assurance_checks',
        'admin_sessions',
        'circles',
        'circle_members',
        'circle_join_requests',
        'circle_invitations',
        'circle_posts',
        'circle_post_replies',
        'reputation_events',
        'conversation_feedback',
        'member_badges',
        'prompt_decks',
        'prompts',
        'conversation_preferences',
        'community_activities',
        'activity_favorites',
        'language_exchange_preferences',
        'login_attempts',
      ]),
    );
  });

  it('have indexes for the main lookup and cleanup paths', async () => {
    const result = await pool.query<{ indexname: string }>(
      "select indexname from pg_indexes where schemaname = 'public'",
    );
    const indexes = result.rows.map((row) => row.indexname);
    expect(indexes).toEqual(
      expect.arrayContaining([
        'sessions_token_hash_unique',
        'sessions_expires_idx',
        'admin_sessions_token_hash_unique',
        'messages_conversation_created_idx',
        'messages_sender_idx',
        'room_memberships_user_status_idx',
        'room_invitations_expires_idx',
        'notifications_expires_idx',
        'matchmaking_queue_joined_idx',
        'login_attempts_locked_idx',
        'login_attempts_updated_idx',
        'audit_logs_created_idx',
        'circle_posts_circle_created_idx',
      ]),
    );
  });

  it('are recorded in the drizzle migrations table and can be re-run as a no-op', async () => {
    const applied = await pool.query<{ count: string }>(
      'select count(*)::text as count from drizzle.__drizzle_migrations',
    );
    expect(Number(applied.rows[0]?.count)).toBeGreaterThanOrEqual(1);
    await expect(runMigrations(pool)).resolves.toBeUndefined();
  });

  it('report database health as ok', async () => {
    const health = await checkDatabaseHealth(pool);
    expect(health.status).toBe('ok');
    expect(health.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('report a failed health check instead of throwing', async () => {
    const deadPool = createDatabasePool({
      connectionString: 'postgresql://nobody:nobody@127.0.0.1:1/none',
      connectionTimeoutMillis: 500,
    });
    const health = await checkDatabaseHealth(deadPool, 1500);
    expect(health.status).toBe('fail');
    await deadPool.end();
  });
});

describe('seed', () => {
  it('inserts demo data and is idempotent', async () => {
    const first = await seedDatabase(db, { demoPassword: 'kismet-demo-password' });
    expect(first.users).toBe(5);
    expect(isStaffSeedAllowed({ NODE_ENV: 'production' })).toBe(false);
    expect(isStaffSeedAllowed({ NODE_ENV: 'test' })).toBe(true);
    expect(first.interests).toBe(16);
    expect(first.communities).toBe(1);
    expect(first.rooms).toBe(1);
    expect(first.events).toBe(1);
    expect(first.conversations).toBe(1);
    expect(first.messages).toBe(3);
    expect(first.reports).toBe(1);

    const second = await seedDatabase(db, { demoPassword: 'kismet-demo-password' });
    expect(second).toEqual(first);

    const pref = await db
      .select()
      .from(s.userPreferences)
      .where(eq(s.userPreferences.userId, SEED_IDS.users.mira));
    expect(pref[0]?.theme).toBe('dark');
  });

  it('uses UTF8 on a fresh embedded database so emoji seed data is stored', async () => {
    const result = await pool.query<{ server_encoding: string }>('show server_encoding');
    expect(result.rows[0]?.server_encoding).toBe('UTF8');
    const reactions = await db.select().from(s.messageReactions);
    expect(reactions.some((row) => row.emoji === '🔥')).toBe(true);
  });
});

describe('constraints', () => {
  it('rejects duplicate, uppercase, reserved-format usernames and duplicate emails', async () => {
    const base = { dateOfBirth: '1995-01-01', passwordHash: null };
    await expectPgError(
      db.insert(s.users).values({ ...base, email: 'dup@test.local', username: 'mira' }),
      '23505',
    );
    await expectPgError(
      db.insert(s.users).values({ ...base, email: 'mira@kismet.local', username: 'someone_new' }),
      '23505',
    );
    await expectPgError(
      db.insert(s.users).values({ ...base, email: 'upper@test.local', username: 'UpperCase' }),
      '23514',
    );
    await expectPgError(
      db.insert(s.users).values({ ...base, email: 'Admin@test.local', username: 'admin' }),
      '23514',
    );
  });

  it('prevents self-blocks, self-friendships, self-matches and duplicate pairs', async () => {
    const mira = SEED_IDS.users.mira;
    const noah = SEED_IDS.users.noah;
    const kai = SEED_IDS.users.kai;

    await expectPgError(db.insert(s.blocks).values({ blockerId: mira, blockedId: mira }), '23514');

    await expectPgError(
      db.insert(s.friendships).values({ requesterId: mira, addresseeId: mira }),
      '23514',
    );
    // mira -> noah is already an accepted seed friendship; the reverse must also be refused.
    await expectPgError(
      db.insert(s.friendships).values({ requesterId: noah, addresseeId: mira, status: 'pending' }),
      '23505',
    );
    // Once declined, a new request in that direction is allowed.
    await db
      .insert(s.friendships)
      .values({ id: 'f0000000-0000-4000-8000-000000000001', requesterId: noah, addresseeId: kai });
    await db
      .update(s.friendships)
      .set({ status: 'declined' })
      .where(eq(s.friendships.id, 'f0000000-0000-4000-8000-000000000001'));
    await expect(
      db.insert(s.friendships).values({ requesterId: noah, addresseeId: kai }),
    ).resolves.toBeDefined();

    await expectPgError(db.insert(s.matches).values({ userAId: mira, userBId: mira }), '23514');
  });

  it('enforces direct conversation keys and message body limits', async () => {
    await expectPgError(
      db.insert(s.conversations).values({ kind: 'direct', directKey: null }),
      '23514',
    );
    await expectPgError(
      db.insert(s.conversations).values({ kind: 'group', directKey: 'a:b' }),
      '23514',
    );
    const conversationId = SEED_IDS.conversation;
    await expectPgError(
      db.insert(s.messages).values({ conversationId, senderId: SEED_IDS.users.mira, body: '' }),
      '23514',
    );
    await expectPgError(
      db
        .insert(s.messages)
        .values({ conversationId, senderId: SEED_IDS.users.mira, body: 'x'.repeat(2001) }),
      '23514',
    );
  });

  it('enforces profile, room, event and moderation bounds', async () => {
    await expectPgError(
      db.insert(s.profiles).values({ userId: SEED_IDS.users.mira, displayName: 'x' }),
      '23514',
    );
    await expectPgError(
      db.insert(s.profiles).values({ userId: SEED_IDS.users.mira, displayName: 'Valid Name' }),
      '23505',
    );
    await expectPgError(
      db
        .insert(s.profiles)
        .values({ userId: 'dddddddd-0000-4000-8000-000000000001', displayName: 'No User' }),
      '23503',
    );
    await expectPgError(
      db.insert(s.rooms).values({ name: 'Too small', slug: 'too-small', capacity: 1 }),
      '23514',
    );
    await expectPgError(
      db.insert(s.events).values({
        title: 'Backwards',
        startsAt: new Date('2026-05-01T12:00:00Z'),
        endsAt: new Date('2026-05-01T11:00:00Z'),
      }),
      '23514',
    );
    await expectPgError(
      db.insert(s.accountRestrictions).values({
        userId: SEED_IDS.users.kai,
        type: 'warning',
        reason: 'x',
        expiresAt: new Date('2000-01-01'),
      }),
      '23514',
    );
  });

  it('cascades account deletion and keeps messages with a null sender', async () => {
    const userId = 'bbbbbbbb-0000-4000-8000-000000000001';
    await db.insert(s.users).values({
      id: userId,
      email: 'cascade@test.local',
      username: 'cascade_user',
      dateOfBirth: '1990-01-01',
    });
    await db.insert(s.profiles).values({ userId, displayName: 'Cascade User' });
    await db.insert(s.userPreferences).values({ userId });
    await db.insert(s.sessions).values({
      userId,
      tokenHash: 'a'.repeat(64),
      expiresAt: new Date(Date.now() + 3600_000),
    });
    await db.insert(s.messages).values({
      id: 'cccccccc-0000-4000-8000-000000000001',
      conversationId: SEED_IDS.conversation,
      senderId: userId,
      body: 'This message outlives the account.',
    });

    await db.delete(s.users).where(eq(s.users.id, userId));

    const profiles = await db.select().from(s.profiles).where(eq(s.profiles.userId, userId));
    const sessions = await db.select().from(s.sessions).where(eq(s.sessions.userId, userId));
    const message = await db
      .select()
      .from(s.messages)
      .where(eq(s.messages.id, 'cccccccc-0000-4000-8000-000000000001'));
    expect(profiles).toHaveLength(0);
    expect(sessions).toHaveLength(0);
    expect(message).toHaveLength(1);
    expect(message[0]?.senderId).toBeNull();
  });

  it('keeps the unread-notification partial index usable', async () => {
    const plan = await pool.query<{ 'QUERY PLAN': string }>(
      `explain select id from notifications where user_id = '${SEED_IDS.users.mira}' and read_at is null`,
    );
    expect(plan.rows.length).toBeGreaterThan(0);
    expect(plan.rows.map((row) => row['QUERY PLAN']).join(' ')).toMatch(/notifications/);
  });
});
