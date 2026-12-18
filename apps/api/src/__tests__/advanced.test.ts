import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadServerConfig, type ServerConfig } from '@kismet/config';
import { createDatabasePool, createDb, type DatabasePool } from '@kismet/database';
import { runMigrations } from '@kismet/database/migrator';
import { SEED_IDS, seedDatabase } from '@kismet/database/seed';
import { startEmbeddedDatabase, type EmbeddedDatabase } from '@kismet/database/testing';
import type {
  AdvancedMatchingPreferenceDto,
  CircleDetail,
  CircleListResponse,
  CirclePostsResponse,
  CommunityActivityListResponse,
  ConversationPreferencesDto,
  DailyActivityResponse,
  DailyPromptResponse,
  InterestDetailResponse,
  InterestDiscoveryResponse,
  InterestSuggestionsResponse,
  LanguageExchangePreferenceDto,
  MyCirclesResponse,
  PromptDecksResponse,
  PublicProfile,
  RateableMatchesResponse,
  ReputationSummary,
} from '@kismet/shared';
import { buildApp, type KismetApp } from '../app.js';

const ORIGIN = 'http://localhost:3000';
const DEMO_PASSWORD = 'kismet-demo-password';
const MIRA = SEED_IDS.users.mira;
const NOAH = SEED_IDS.users.noah;
const KAI = SEED_IDS.users.kai;

let embedded: EmbeddedDatabase;
let pool: DatabasePool;
let built: KismetApp;
let app: FastifyInstance;

interface Session {
  cookieHeader: string;
  csrf: string;
  userId: string;
}

function testConfig(): ServerConfig {
  return loadServerConfig({
    NODE_ENV: 'test',
    DATABASE_URL: embedded.connectionString,
    LOG_LEVEL: 'silent',
    RATE_LIMIT_MAX: '100000',
    AUTH_RATE_LIMIT_MAX: '1000',
    UPLOAD_DIR: '/tmp/kismet-advanced-test-uploads',
  });
}

function sessionFrom(response: LightMyRequestResponse): Session {
  const cookies: Record<string, string> = {};
  for (const cookie of response.cookies ?? []) cookies[cookie.name] = cookie.value;
  return {
    cookieHeader: Object.entries(cookies)
      .map(([name, value]) => `${name}=${value}`)
      .join('; '),
    csrf: cookies.kismet_csrf ?? '',
    userId: (response.json() as { data: { user: { id: string } } }).data.user.id,
  };
}

async function loginDemo(username: 'mira' | 'noah' | 'kai'): Promise<Session> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { origin: ORIGIN, 'user-agent': 'advanced-test' },
    payload: { email: `${username}@kismet.local`, password: DEMO_PASSWORD },
  });
  expect(response.statusCode).toBe(200);
  return sessionFrom(response);
}

async function api(
  session: Session | null,
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  url: string,
  payload?: unknown,
): Promise<LightMyRequestResponse> {
  const headers: Record<string, string> = { origin: ORIGIN };
  if (session) {
    headers.cookie = session.cookieHeader;
    headers['x-csrf-token'] = session.csrf;
  }
  return app.inject({
    method,
    url,
    headers,
    ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}),
  });
}

function data<T>(response: LightMyRequestResponse): T {
  expect(response.statusCode, response.body).toBeLessThan(300);
  return (response.json() as { data: T }).data;
}

let mira: Session;
let noah: Session;
let kai: Session;

async function resetData(): Promise<void> {
  await pool.query('delete from activity_favorites');
  await pool.query('delete from language_exchange_preferences');
  await pool.query('delete from conversation_preferences');
  await pool.query('delete from member_badges');
  await pool.query('delete from conversation_feedback');
  await pool.query('delete from reputation_events');
  await pool.query('delete from circle_post_replies');
  await pool.query('delete from circle_posts');
  await pool.query('delete from circle_invitations');
  await pool.query('delete from circle_join_requests');
  await pool.query('delete from circle_members');
  await pool.query('delete from circles');
  await pool.query('update rooms set circle_id = null');
  await pool.query('delete from rooms where id <> $1', [SEED_IDS.room]);
  await pool.query('update events set circle_id = null');
  await pool.query('delete from events where id <> $1', [SEED_IDS.event]);
  await pool.query('delete from blocks');
  await pool.query('delete from reports where id <> $1', [SEED_IDS.report]);
  await pool.query('delete from moderation_actions where case_id <> $1', [SEED_IDS.case]);
  await pool.query('delete from moderation_cases where id <> $1', [SEED_IDS.case]);
  await pool.query('update matchmaking_preferences set advanced_matching_enabled = false');
  await pool.query(
    "update users set created_at = '2026-12-01T00:00:00Z' where username in ('mira', 'noah', 'kai')",
  );
}

beforeAll(async () => {
  embedded = await startEmbeddedDatabase();
  pool = createDatabasePool({ connectionString: embedded.connectionString, max: 5 });
  await runMigrations(pool);
  await seedDatabase(createDb(pool));
  built = await buildApp({ config: testConfig(), pool, logger: false });
  app = built.app;
  mira = await loginDemo('mira');
  noah = await loginDemo('noah');
  kai = await loginDemo('kai');
}, 180_000);

beforeEach(async () => {
  await resetData();
});

afterAll(async () => {
  await app.close();
  await pool.end();
  await embedded.stop();
}, 60_000);

async function createCircle(
  session: Session,
  overrides: Record<string, unknown> = {},
): Promise<CircleDetail> {
  return data<CircleDetail>(
    await api(session, 'POST', '/api/v1/circles', {
      name: 'Weekend Film Circle',
      description: 'Small group for film talks.',
      joinPolicy: 'open',
      maxMembers: 4,
      discoverable: true,
      tags: ['film'],
      ...overrides,
    }),
  );
}

describe('circles', () => {
  it('handles join rules (open, request, invite), roles, feed, leaving and closing', async () => {
    // Open circle: direct join.
    const open = await createCircle(mira);
    expect(open.owner?.id).toBe(MIRA);
    const joined = data<{ status: string; circle: CircleDetail }>(
      await api(kai, 'POST', `/api/v1/circles/${open.id}/join`, {}),
    );
    expect(joined.status).toBe('joined');
    expect(joined.circle.memberCount).toBe(2);

    // Request circle: pending request, manager approves.
    const requestCircle = await createCircle(mira, {
      name: 'Request Circle',
      joinPolicy: 'request',
    });
    const requested = data<{ status: string }>(
      await api(noah, 'POST', `/api/v1/circles/${requestCircle.id}/join`, {
        message: 'I like films too',
      }),
    );
    expect(requested.status).toBe('requested');
    const withRequest = data<CircleDetail>(
      await api(mira, 'GET', `/api/v1/circles/${requestCircle.id}`),
    );
    expect(withRequest.pendingRequests).toHaveLength(1);
    expect(withRequest.pendingRequests[0]?.message).toBe('I like films too');
    const requestId = withRequest.pendingRequests[0]!.id;
    const approved = data<CircleDetail>(
      await api(mira, 'POST', `/api/v1/circles/${requestCircle.id}/requests/${requestId}/approve`),
    );
    expect(approved.members.some((member) => member.user.id === NOAH)).toBe(true);
    expect(approved.pendingRequests).toHaveLength(0);

    // Invite circle: invitation appears in /circles/mine and can be accepted.
    const inviteCircle = await createCircle(mira, {
      name: 'Invite Circle',
      joinPolicy: 'invite',
    });
    expect((await api(kai, 'POST', `/api/v1/circles/${inviteCircle.id}/join`, {})).statusCode).toBe(
      403,
    );
    const invited = await api(mira, 'POST', `/api/v1/circles/${inviteCircle.id}/invitations`, {
      username: 'kai',
    });
    expect(invited.statusCode).toBe(201);
    const mine = data<MyCirclesResponse>(await api(kai, 'GET', '/api/v1/circles/mine'));
    const invitation = mine.invitations.find((item) => item.circle.id === inviteCircle.id);
    expect(invitation).toBeDefined();
    const accepted = data<{ status: string; circle: CircleDetail }>(
      await api(kai, 'POST', `/api/v1/circle-invitations/${invitation!.id}/accept`),
    );
    expect(accepted.status).toBe('accepted');
    expect(accepted.circle.isMember).toBe(true);

    // Full circle rejects new members (3-member bound).
    const small = await createCircle(mira, { name: 'Tiny Circle', maxMembers: 3 });
    data(await api(kai, 'POST', `/api/v1/circles/${small.id}/join`, {}));
    await pool.query('insert into circle_members (circle_id, user_id, role) values ($1, $2, $3)', [
      small.id,
      SEED_IDS.users.moderator,
      'member',
    ]);
    const full = await api(noah, 'POST', `/api/v1/circles/${small.id}/join`, {});
    expect(full.statusCode).toBe(409);

    // Discussion feed is members-only and supports posts, replies and deletes.
    expect((await api(noah, 'GET', `/api/v1/circles/${open.id}/posts`)).statusCode).toBe(403);
    const post = data<{ id: string; body: string }>(
      await api(kai, 'POST', `/api/v1/circles/${open.id}/posts`, { body: 'Hello circle!' }),
    );
    expect(post.body).toBe('Hello circle!');
    const reply = await api(mira, 'POST', `/api/v1/circles/${open.id}/posts/${post.id}/replies`, {
      body: 'Welcome Kai',
    });
    expect(reply.statusCode).toBe(201);
    const feed = data<CirclePostsResponse>(
      await api(mira, 'GET', `/api/v1/circles/${open.id}/posts`),
    );
    expect(feed.posts[0]?.replies[0]?.body).toBe('Welcome Kai');

    // Owner makes a moderator; moderator removes a member; owner cannot be removed.
    data(await api(noah, 'POST', `/api/v1/circles/${open.id}/join`, {}));
    data(
      await api(mira, 'PATCH', `/api/v1/circles/${open.id}/members/${KAI}`, {
        role: 'moderator',
      }),
    );
    expect(
      (await api(kai, 'DELETE', `/api/v1/circles/${open.id}/members/${MIRA}`)).statusCode,
    ).toBe(403);
    const removed = data<CircleDetail>(
      await api(kai, 'DELETE', `/api/v1/circles/${open.id}/members/${NOAH}`),
    );
    expect(removed.members.some((member) => member.user.id === NOAH)).toBe(false);
    expect(removed.members.some((member) => member.user.id === MIRA)).toBe(true);

    // Members can leave; the owner must close instead.
    const leaveSet = await createCircle(mira, { name: 'Leaving Circle' });
    data(await api(noah, 'POST', `/api/v1/circles/${leaveSet.id}/join`, {}));
    expect((await api(noah, 'POST', `/api/v1/circles/${leaveSet.id}/leave`)).statusCode).toBe(200);
    expect((await api(mira, 'POST', `/api/v1/circles/${leaveSet.id}/leave`)).statusCode).toBe(400);
    const closed = data<CircleDetail>(
      await api(mira, 'POST', `/api/v1/circles/${leaveSet.id}/close`),
    );
    expect(closed.status).toBe('closed');
    expect((await api(noah, 'GET', `/api/v1/circles/${leaveSet.id}`)).statusCode).toBe(404);
    expect(
      (await api(mira, 'POST', `/api/v1/circles/${leaveSet.id}/posts`, { body: 'After close' }))
        .statusCode,
    ).toBe(409);
  });

  it('enforces discoverability privacy, block rules and reporting', async () => {
    const hidden = await createCircle(mira, {
      name: 'Hidden Circle',
      discoverable: false,
    });
    expect((await api(noah, 'GET', `/api/v1/circles/${hidden.id}`)).statusCode).toBe(404);
    const listed = data<CircleListResponse>(await api(noah, 'GET', '/api/v1/circles'));
    expect(listed.circles.some((circle) => circle.id === hidden.id)).toBe(false);
    // Owner still sees it in their own list.
    const mine = data<MyCirclesResponse>(await api(mira, 'GET', '/api/v1/circles/mine'));
    expect(mine.circles.some((circle) => circle.id === hidden.id)).toBe(true);

    const open = await createCircle(mira, { name: 'Blocked Circle' });
    const block = await api(mira, 'POST', '/api/v1/blocks', { userId: KAI });
    expect(block.statusCode).toBe(201);
    expect((await api(kai, 'GET', `/api/v1/circles/${open.id}`)).statusCode).toBe(404);
    expect((await api(kai, 'POST', `/api/v1/circles/${open.id}/join`, {})).statusCode).toBe(404);
    await api(mira, 'DELETE', `/api/v1/blocks/${KAI}`);

    // Reporting uses the existing safety report boundary.
    const report = await api(noah, 'POST', '/api/v1/reports', {
      category: 'harassment',
      reportedUserId: MIRA,
      contextType: 'other',
      contextId: open.id,
      description: 'Reported from a circle page in the API test.',
    });
    expect(report.statusCode).toBe(201);
  });

  it('links rooms to a circle and shows them on the circle', async () => {
    const circle = await createCircle(mira);
    const room = data<{ id: string }>(
      await api(mira, 'POST', '/api/v1/rooms', {
        name: 'Circle Linked Room',
        interests: ['film'],
      }),
    );
    const linked = data<CircleDetail>(
      await api(mira, 'POST', `/api/v1/circles/${circle.id}/links`, { roomId: room.id }),
    );
    expect(linked.linkedRooms.some((item) => item.id === room.id)).toBe(true);
    // Members cannot link rooms they do not own.
    data(await api(noah, 'POST', `/api/v1/circles/${circle.id}/join`, {}));
    expect(
      (await api(noah, 'POST', `/api/v1/circles/${circle.id}/links`, { roomId: room.id }))
        .statusCode,
    ).toBe(403);
  });
});

describe('interest discovery', () => {
  it('browses and searches interests and returns people, rooms and circles', async () => {
    const film = await createCircle(mira, { name: 'Film Fans', tags: ['film'] });
    const room = data<{ id: string }>(
      await api(mira, 'POST', '/api/v1/rooms', {
        name: 'Film Room',
        interests: ['film'],
      }),
    );
    const list = data<InterestDiscoveryResponse>(
      await api(mira, 'GET', '/api/v1/discovery/interests?q=film'),
    );
    expect(list.interests.some((item) => item.slug === 'film')).toBe(true);
    const detail = data<InterestDetailResponse>(
      await api(mira, 'GET', '/api/v1/discovery/interests/film'),
    );
    expect(detail.people.some((person) => person.username === 'noah')).toBe(true);
    expect(
      detail.people.find((person) => person.username === 'noah')?.sharedInterests.length,
    ).toBeGreaterThan(0);
    expect(detail.rooms.some((item) => item.id === room.id)).toBe(true);
    expect(detail.circles.some((item) => item.id === film.id)).toBe(true);
    expect(
      (await api(mira, 'GET', '/api/v1/discovery/interests/not-a-real-interest')).statusCode,
    ).toBe(404);
  });

  it('suggests people and rooms by shared interests and shows mutual signals on profiles', async () => {
    const room = data<{ id: string }>(
      await api(mira, 'POST', '/api/v1/rooms', {
        name: 'Shared Music Room',
        interests: ['music', 'film'],
      }),
    );
    const suggestions = data<InterestSuggestionsResponse>(
      await api(mira, 'GET', '/api/v1/discovery/suggestions'),
    );
    expect(suggestions.myInterests).toEqual(expect.arrayContaining(['film', 'music']));
    const noahSuggestion = suggestions.people.find((person) => person.username === 'noah');
    expect(noahSuggestion).toBeDefined();
    expect(noahSuggestion?.sharedInterests).toEqual(expect.arrayContaining(['Film', 'Music']));
    expect(suggestions.rooms.some((item) => item.id === room.id)).toBe(true);

    const profile = data<PublicProfile>(await api(mira, 'GET', '/api/v1/profiles/noah'));
    expect(profile.sharedInterests?.map((interest) => interest.slug)).toEqual(
      expect.arrayContaining(['film', 'music']),
    );
    const kaiView = data<PublicProfile>(await api(kai, 'GET', '/api/v1/profiles/noah'));
    expect(kaiView.sharedInterests ?? []).toHaveLength(0);
  });
});

describe('reputation, feedback and badges', () => {
  it('awards positive-only points with a transparent breakdown and rateable matches', async () => {
    const matches = data<RateableMatchesResponse>(
      await api(mira, 'GET', '/api/v1/reputation/matches'),
    );
    const seedMatch = matches.matches.find((item) => item.matchId === SEED_IDS.match);
    expect(seedMatch?.peer.username).toBe('noah');
    expect(seedMatch?.rated).toBe(false);

    const feedback = await api(mira, 'POST', '/api/v1/reputation/feedback', {
      matchId: SEED_IDS.match,
      helpful: true,
    });
    expect(feedback.statusCode).toBe(201);
    expect(
      (
        await api(mira, 'POST', '/api/v1/reputation/feedback', {
          matchId: SEED_IDS.match,
          helpful: true,
        })
      ).statusCode,
    ).toBe(409);

    const noahSummary = data<ReputationSummary>(await api(noah, 'GET', '/api/v1/me/reputation'));
    const conversationRow = noahSummary.breakdown.find(
      (item) => item.kind === 'conversation_completed',
    );
    const feedbackRow = noahSummary.breakdown.find((item) => item.kind === 'positive_feedback');
    expect(conversationRow?.count).toBe(1);
    expect(conversationRow?.earned).toBe(2);
    expect(feedbackRow?.count).toBe(1);
    expect(feedbackRow?.earned).toBe(2);
    expect(noahSummary.totalPoints).toBe(4);
    expect(noahSummary.badges.map((badge) => badge.key)).toEqual(
      expect.arrayContaining(['first_conversation', 'kind_voice']),
    );
    expect(noahSummary.rules).toHaveLength(4);
    expect(noahSummary.note).toMatch(/only adds points/i);

    const miraSummary = data<ReputationSummary>(await api(mira, 'GET', '/api/v1/me/reputation'));
    expect(
      miraSummary.breakdown.find((item) => item.kind === 'conversation_completed')?.earned,
    ).toBe(2);

    // A neutral rating records the answer and awards nothing.
    const before = data<ReputationSummary>(await api(noah, 'GET', '/api/v1/me/reputation'));
    const neutral = await api(noah, 'POST', '/api/v1/reputation/feedback', {
      matchId: SEED_IDS.match,
      helpful: false,
    });
    expect(neutral.statusCode).toBe(201);
    const after = data<ReputationSummary>(await api(noah, 'GET', '/api/v1/me/reputation'));
    expect(after.totalPoints).toBeLessThanOrEqual(before.totalPoints);
    const negative = await pool.query(
      'select count(*)::int as count from reputation_events where points <= 0',
    );
    expect(negative.rows[0].count).toBe(0);
  });

  it('awards good standing periods and helpful reports, never deductions', async () => {
    await pool.query("update users set created_at = now() - interval '95 days' where id = $1", [
      KAI,
    ]);
    const standing = data<ReputationSummary>(await api(kai, 'GET', '/api/v1/me/reputation'));
    const standingRow = standing.breakdown.find((item) => item.kind === 'good_standing');
    expect(standingRow?.count).toBe(3);
    expect(standingRow?.earned).toBe(3);
    expect(standing.badges.some((badge) => badge.key === 'steady_member')).toBe(true);
    // Calling twice is idempotent.
    const again = data<ReputationSummary>(await api(kai, 'GET', '/api/v1/me/reputation'));
    expect(again.totalPoints).toBe(standing.totalPoints);

    const caseId = 'aaaa0000-0000-4000-8000-000000000001';
    const reportId = 'aaaa0000-0000-4000-8000-000000000002';
    await pool.query(
      `insert into moderation_cases (id, subject_user_id, status, priority, summary)
       values ($1, $2, 'actioned', 'medium', 'Phase 9 helpful report test')`,
      [caseId, KAI],
    );
    await pool.query(
      `insert into reports (id, reporter_id, reported_user_id, category, description, case_id, status)
       values ($1, $2, $3, 'spam', 'Reported promotional spam', $4, 'resolved')`,
      [reportId, NOAH, KAI, caseId],
    );
    await pool.query(
      `insert into moderation_actions (case_id, moderator_id, target_user_id, action_type, reason)
       values ($1, $2, $3, 'warn', 'Confirmed spam')`,
      [caseId, SEED_IDS.users.moderator, KAI],
    );
    const summary = data<ReputationSummary>(await api(noah, 'GET', '/api/v1/me/reputation'));
    const helpful = summary.breakdown.find((item) => item.kind === 'helpful_report');
    expect(helpful?.count).toBe(1);
    expect(helpful?.earned).toBe(2);
    expect(summary.badges.some((badge) => badge.key === 'helpful_neighbor')).toBe(true);
  });
});

describe('prompts, icebreakers and conversation preferences', () => {
  it('serves a daily prompt, decks and opt-in depth preferences', async () => {
    const daily = data<DailyPromptResponse>(await api(mira, 'GET', '/api/v1/prompts/daily'));
    expect(daily.prompt.text.length).toBeGreaterThan(10);
    expect(daily.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const decks = data<PromptDecksResponse>(await api(mira, 'GET', '/api/v1/prompts/decks'));
    expect(decks.decks.map((deck) => deck.slug)).toEqual(
      expect.arrayContaining(['call-icebreakers', 'room-icebreakers', 'daily-discovery']),
    );
    const callDeck = decks.decks.find((deck) => deck.slug === 'call-icebreakers');
    expect(callDeck?.prompts.length).toBeGreaterThanOrEqual(4);

    const prefs = data<ConversationPreferencesDto>(
      await api(mira, 'GET', '/api/v1/me/conversation-preferences'),
    );
    expect(prefs).toEqual({ enabled: false, topics: [], depth: 'medium' });

    const saved = data<ConversationPreferencesDto>(
      await api(mira, 'PUT', '/api/v1/me/conversation-preferences', {
        enabled: true,
        topics: ['film', 'music'],
        depth: 'light',
      }),
    );
    expect(saved.depth).toBe('light');
    const filtered = data<PromptDecksResponse>(
      await api(mira, 'GET', '/api/v1/prompts/decks?deck=call-icebreakers'),
    );
    expect(filtered.decks[0]?.prompts.every((prompt) => prompt.depth === 'light')).toBe(true);
    const invalid = await api(mira, 'PUT', '/api/v1/me/conversation-preferences', {
      enabled: true,
      topics: ['not-a-real-topic'],
      depth: 'light',
    });
    expect(invalid.statusCode).toBe(400);
  });
});

describe('community activities and language exchange', () => {
  it('lists activities, serves daily discovery, favorites and language exchange preferences', async () => {
    const list = data<CommunityActivityListResponse>(await api(mira, 'GET', '/api/v1/activities'));
    expect(list.activities.length).toBeGreaterThanOrEqual(6);
    expect(list.activities.every((activity) => activity.favorited === false)).toBe(true);
    const languageActivity = list.activities.find(
      (activity) => activity.slug === 'language-exchange-cafe',
    );
    expect(languageActivity).toBeDefined();

    const daily = data<DailyActivityResponse>(await api(mira, 'GET', '/api/v1/activities/daily'));
    expect(daily.activity.id).toBeTruthy();
    expect(daily.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const fav = data<{ favorited: boolean }>(
      await api(mira, 'POST', `/api/v1/activities/${languageActivity!.id}/favorite`),
    );
    expect(fav.favorited).toBe(true);
    const grouped = data<CommunityActivityListResponse>(
      await api(mira, 'GET', '/api/v1/activities?kind=language_exchange'),
    );
    expect(grouped.activities[0]?.favorited).toBe(true);
    expect(grouped.activities[0]?.favoriteCount).toBe(1);
    const unfav = data<{ favorited: boolean }>(
      await api(mira, 'DELETE', `/api/v1/activities/${languageActivity!.id}/favorite`),
    );
    expect(unfav.favorited).toBe(false);

    const initial = data<LanguageExchangePreferenceDto>(
      await api(mira, 'GET', '/api/v1/me/language-exchange'),
    );
    expect(initial).toEqual({ enabled: false, nativeLanguage: null, learningLanguage: null });
    const saved = data<LanguageExchangePreferenceDto>(
      await api(mira, 'PUT', '/api/v1/me/language-exchange', {
        enabled: true,
        nativeLanguage: 'en',
        learningLanguage: 'es',
      }),
    );
    expect(saved).toEqual({ enabled: true, nativeLanguage: 'en', learningLanguage: 'es' });
    const same = await api(mira, 'PUT', '/api/v1/me/language-exchange', {
      enabled: true,
      nativeLanguage: 'en',
      learningLanguage: 'en',
    });
    expect(same.statusCode).toBe(400);
  });
});

describe('advanced matching preference', () => {
  it('is opt-in, documented with weights and persists the choice', async () => {
    const initial = data<AdvancedMatchingPreferenceDto>(
      await api(mira, 'GET', '/api/v1/me/matching/advanced'),
    );
    expect(initial.enabled).toBe(false);
    const weightSum =
      initial.weights.compatibility + initial.weights.reputation + initial.weights.sharedInterests;
    expect(weightSum).toBeCloseTo(1, 5);
    expect(initial.fifoWindow).toBeGreaterThan(1);
    expect(initial.note).toMatch(/both/i);

    const enabled = data<AdvancedMatchingPreferenceDto>(
      await api(mira, 'PUT', '/api/v1/me/matching/advanced', { enabled: true }),
    );
    expect(enabled.enabled).toBe(true);
    const row = await pool.query(
      'select advanced_matching_enabled as enabled from matchmaking_preferences where user_id = $1',
      [MIRA],
    );
    expect(row.rows[0]?.enabled).toBe(true);
    // Other members stay opted out until they choose it themselves.
    const noahPref = data<AdvancedMatchingPreferenceDto>(
      await api(noah, 'GET', '/api/v1/me/matching/advanced'),
    );
    expect(noahPref.enabled).toBe(false);
    const disabled = data<AdvancedMatchingPreferenceDto>(
      await api(mira, 'PUT', '/api/v1/me/matching/advanced', { enabled: false }),
    );
    expect(disabled.enabled).toBe(false);
  });
});
