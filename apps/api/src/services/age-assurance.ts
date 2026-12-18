import { randomUUID } from 'node:crypto';
import { desc, eq } from 'drizzle-orm';
import type { ServerConfig } from '@kismet/config';
import { AGE_POLICY_VERSION, type AgeAssuranceOverview } from '@kismet/shared';
import { ageAssuranceChecks, users, type Database } from '@kismet/database';
import type { SetBirthdayInput, AgeAssuranceStartInput } from '@kismet/validation';
import type { RequestMeta } from '../context.js';
import { writeAudit } from './audit.js';

export interface AgeAssuranceProvider {
  /** Stable provider id stored on every check record. */
  readonly name: string;
  /** False for the default adapter: nothing is configured and nothing may be verified. */
  readonly configured: boolean;
  readonly mode: 'none' | 'test' | 'provider';
  readonly notice: string;
  /**
   * Starts a consent-based age check. A real provider returns a redirect URL and
   * later a signed result. An unconfigured provider returns `unconfigured` and
   * never returns `verified`.
   */
  startConsent(input: {
    userId: string;
    returnUrl?: string;
  }): Promise<
    | { status: 'unconfigured' }
    | { status: 'pending'; reference: string; redirectUrl: string | null }
    | { status: 'verified'; reference: string; assuranceLevel: string }
    | { status: 'failed'; reference: string; reason: string }
  >;
}

/**
 * Honest default. No provider credentials exist, so Kismet cannot check age and
 * says so. Self-declared birthdays remain available, but never count as verified.
 */
export function createUnconfiguredAgeAssuranceProvider(): AgeAssuranceProvider {
  return {
    name: 'none',
    configured: false,
    mode: 'none',
    notice:
      'No age-assurance provider is configured. Kismet does not verify your age or use camera or microphone data for age detection.',
    async startConsent() {
      return { status: 'unconfigured' };
    },
  };
}

/**
 * Deterministic adapter for tests and local development only. The config schema
 * rejects it when NODE_ENV=production.
 */
export function createTestAgeAssuranceProvider(): AgeAssuranceProvider {
  return {
    name: 'test',
    configured: true,
    mode: 'test',
    notice:
      'Test age-assurance adapter. This is a local test check and is not available in production.',
    async startConsent({ userId }) {
      return {
        status: 'verified',
        reference: `test:${userId}:${randomUUID()}`,
        assuranceLevel: 'test_only',
      };
    },
  };
}

export function createAgeAssuranceProvider(config: Pick<ServerConfig, 'AGE_ASSURANCE_PROVIDER'>) {
  if (config.AGE_ASSURANCE_PROVIDER === 'test') return createTestAgeAssuranceProvider();
  return createUnconfiguredAgeAssuranceProvider();
}

const selfDeclarationNotice =
  'You can enter your date of birth. This is self-declared only and is not an identity or age verification.';

export function createAgeAssuranceService(deps: {
  db: Database;
  config: Pick<ServerConfig, 'AGE_ASSURANCE_PROVIDER' | 'NODE_ENV'>;
  provider?: AgeAssuranceProvider;
}) {
  const { db, config } = deps;
  const provider =
    deps.provider ??
    createAgeAssuranceProvider(
      config.NODE_ENV === 'production' && config.AGE_ASSURANCE_PROVIDER === 'test'
        ? { AGE_ASSURANCE_PROVIDER: 'none' }
        : config,
    );

  function isAdult(dateOfBirth: string | null): boolean {
    if (!dateOfBirth) return false;
    const dob = new Date(`${dateOfBirth}T00:00:00Z`);
    if (Number.isNaN(dob.getTime())) return false;
    const now = new Date();
    let age = now.getUTCFullYear() - dob.getUTCFullYear();
    const before =
      now.getUTCMonth() < dob.getUTCMonth() ||
      (now.getUTCMonth() === dob.getUTCMonth() && now.getUTCDate() < dob.getUTCDate());
    if (before) age -= 1;
    return age >= 18;
  }

  async function getOverview(userId: string): Promise<AgeAssuranceOverview> {
    const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    const checks = await db
      .select()
      .from(ageAssuranceChecks)
      .where(eq(ageAssuranceChecks.userId, userId))
      .orderBy(desc(ageAssuranceChecks.createdAt))
      .limit(10);
    return {
      agePolicyVersion: AGE_POLICY_VERSION,
      status: user?.ageAssuranceStatus ?? 'self_declared',
      dateOfBirth: user?.dateOfBirth ?? null,
      ageAssuredAt: user?.ageAssuredAt?.toISOString() ?? null,
      isAdult: isAdult(user?.dateOfBirth ?? null),
      provider: {
        name: provider.name,
        configured: provider.configured,
        mode: provider.mode,
        notice: provider.configured
          ? provider.notice
          : `${provider.notice} ${selfDeclarationNotice}`,
      },
      selfDeclarationAccepted: Boolean(user?.dateOfBirth),
      checks: checks.map((check) => ({
        id: check.id,
        provider: check.provider,
        status: check.status,
        assuranceLevel: check.assuranceLevel,
        reference: check.reference,
        createdAt: check.createdAt.toISOString(),
      })),
    };
  }

  return {
    provider,
    getOverview,

    async setBirthday(
      userId: string,
      input: SetBirthdayInput,
      meta: RequestMeta,
    ): Promise<AgeAssuranceOverview> {
      const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      if (!user) return getOverview(userId);
      const keepVerified = user.ageAssuranceStatus === 'provider_verified' && user.ageAssuredAt;
      await db
        .update(users)
        .set({
          dateOfBirth: input.dateOfBirth,
          ageAssuranceStatus: keepVerified ? 'provider_verified' : 'self_declared',
          updatedAt: new Date(),
        })
        .where(eq(users.id, userId));
      await writeAudit(db, {
        actorId: userId,
        actorRole: user.role,
        action: 'age_assurance.self_declared',
        entityType: 'user',
        entityId: userId,
        ipHash: meta.ipHash,
        userAgent: meta.userAgent,
        metadata: { agePolicyVersion: AGE_POLICY_VERSION },
      });
      return getOverview(userId);
    },

    async startVerification(
      userId: string,
      input: AgeAssuranceStartInput,
      meta: RequestMeta,
    ): Promise<{
      configured: boolean;
      status: 'unconfigured' | 'pending' | 'verified' | 'failed';
      redirectUrl?: string | null;
      reference?: string;
      overview: AgeAssuranceOverview;
    }> {
      const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      if (!user) throw new Error('User not found');
      if (!provider.configured) {
        await writeAudit(db, {
          actorId: userId,
          actorRole: user.role,
          action: 'age_assurance.unconfigured_requested',
          entityType: 'user',
          entityId: userId,
          ipHash: meta.ipHash,
          userAgent: meta.userAgent,
          metadata: { provider: provider.name, consent: input.consent },
        });
        return { configured: false, status: 'unconfigured', overview: await getOverview(userId) };
      }

      const result = await provider.startConsent({
        userId,
        ...(input.returnUrl ? { returnUrl: input.returnUrl } : {}),
      });
      if (result.status === 'unconfigured') {
        return { configured: false, status: 'unconfigured', overview: await getOverview(userId) };
      }

      const now = new Date();
      await db.insert(ageAssuranceChecks).values({
        userId,
        provider: provider.name,
        status: result.status,
        assuranceLevel: 'assuranceLevel' in result ? result.assuranceLevel : null,
        reference: result.reference,
        details: {
          consent: true,
          ...(result.status === 'failed' ? { reason: result.reason } : {}),
          ...(result.status === 'pending' ? { redirectUrl: result.redirectUrl } : {}),
        },
      });

      if (result.status === 'verified') {
        await db
          .update(users)
          .set({ ageAssuranceStatus: 'provider_verified', ageAssuredAt: now, updatedAt: now })
          .where(eq(users.id, userId));
      }

      await writeAudit(db, {
        actorId: userId,
        actorRole: user.role,
        action: 'age_assurance.check',
        entityType: 'user',
        entityId: userId,
        ipHash: meta.ipHash,
        userAgent: meta.userAgent,
        metadata: {
          provider: provider.name,
          status: result.status,
          reference: result.reference,
          ...(result.status === 'verified' ? { assuranceLevel: result.assuranceLevel } : {}),
        },
      });

      return {
        configured: true,
        status: result.status,
        reference: result.reference,
        ...(result.status === 'pending' ? { redirectUrl: result.redirectUrl } : {}),
        overview: await getOverview(userId),
      };
    },
  };
}

export type AgeAssuranceService = ReturnType<typeof createAgeAssuranceService>;
