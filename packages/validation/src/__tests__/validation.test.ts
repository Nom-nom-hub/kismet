import { describe, expect, it } from 'vitest';
import {
  bioSchema,
  createReportSchema,
  displayNameSchema,
  emailSchema,
  formatZodIssues,
  healthQuerySchema,
  paginationQuerySchema,
  passwordSchema,
  usernameSchema,
  uuidSchema,
} from '../index.js';

describe('usernameSchema', () => {
  it('normalizes case and surrounding whitespace', () => {
    expect(usernameSchema.parse('  Mira_Lane ')).toBe('mira_lane');
  });

  it.each(['ab', '1mira', 'mira-lane', 'mira lane', 'a'.repeat(25), '_mira', 'mira!'])(
    'rejects %j',
    (value) => {
      expect(usernameSchema.safeParse(value).success).toBe(false);
    },
  );

  it('rejects reserved names, including after normalization', () => {
    expect(usernameSchema.safeParse('Admin').success).toBe(false);
    expect(usernameSchema.safeParse('kismet').success).toBe(false);
    expect(usernameSchema.safeParse('support').success).toBe(false);
  });
});

describe('displayNameSchema', () => {
  it('collapses whitespace and trims', () => {
    expect(displayNameSchema.parse('  Mira   Lane  ')).toBe('Mira Lane');
  });

  it('rejects too short, too long and control characters', () => {
    expect(displayNameSchema.safeParse(' M ').success).toBe(false);
    expect(displayNameSchema.safeParse('a'.repeat(41)).success).toBe(false);
    expect(displayNameSchema.safeParse('Mira\u0007Lane').success).toBe(false);
  });
});

describe('email, password and bio', () => {
  it('normalizes emails and rejects invalid ones', () => {
    expect(emailSchema.parse(' Mira@Example.COM ')).toBe('mira@example.com');
    expect(emailSchema.safeParse('not-an-email').success).toBe(false);
  });

  it('enforces password length bounds', () => {
    expect(passwordSchema.safeParse('short').success).toBe(false);
    expect(passwordSchema.safeParse('x'.repeat(129)).success).toBe(false);
    expect(passwordSchema.safeParse('quiet-harbor-lantern-42').success).toBe(true);
  });

  it('caps bio length', () => {
    expect(bioSchema.parse('  hello  ')).toBe('hello');
    expect(bioSchema.safeParse('x'.repeat(281)).success).toBe(false);
  });
});

describe('uuidSchema', () => {
  it('accepts v4 uuids and rejects junk', () => {
    expect(uuidSchema.safeParse('11111111-1111-4111-8111-111111111111').success).toBe(true);
    expect(uuidSchema.safeParse('not-a-uuid').success).toBe(false);
  });
});

describe('paginationQuerySchema', () => {
  it('applies defaults and coerces query strings', () => {
    expect(paginationQuerySchema.parse({})).toEqual({ limit: 20 });
    expect(paginationQuerySchema.parse({ limit: '50', cursor: 'abc' })).toEqual({
      limit: 50,
      cursor: 'abc',
    });
  });

  it('enforces bounds', () => {
    expect(paginationQuerySchema.safeParse({ limit: '0' }).success).toBe(false);
    expect(paginationQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
    expect(paginationQuerySchema.safeParse({ limit: '1.5' }).success).toBe(false);
    expect(paginationQuerySchema.safeParse({ cursor: 'x'.repeat(600) }).success).toBe(false);
  });
});

describe('healthQuerySchema', () => {
  it('accepts only explicit booleans', () => {
    expect(healthQuerySchema.parse({})).toEqual({ verbose: false });
    expect(healthQuerySchema.parse({ verbose: 'true' })).toEqual({ verbose: true });
    expect(healthQuerySchema.parse({ verbose: 'false' })).toEqual({ verbose: false });
    expect(healthQuerySchema.safeParse({ verbose: 'yes' }).success).toBe(false);
  });
});

describe('createReportSchema', () => {
  const base = {
    category: 'harassment',
    reportedUserId: '11111111-1111-4111-8111-111111111111',
    contextType: 'video_match',
  };

  it('accepts a minimal valid report', () => {
    expect(createReportSchema.safeParse(base).success).toBe(true);
  });

  it('requires a description for "other" reports', () => {
    const result = createReportSchema.safeParse({ ...base, category: 'other' });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(formatZodIssues(result.error)[0]).toMatchObject({
        path: 'description',
        code: 'custom',
      });
    }
    expect(
      createReportSchema.safeParse({
        ...base,
        category: 'other',
        description: 'Something odd happened',
      }).success,
    ).toBe(true);
  });

  it('rejects profile reports whose contextId is another user', () => {
    const result = createReportSchema.safeParse({
      ...base,
      contextType: 'profile',
      contextId: '22222222-2222-4222-8222-222222222222',
    });
    expect(result.success).toBe(false);
    expect(
      createReportSchema.safeParse({
        ...base,
        contextType: 'profile',
        contextId: base.reportedUserId,
      }).success,
    ).toBe(true);
  });

  it('rejects unknown categories and over-long descriptions', () => {
    expect(createReportSchema.safeParse({ ...base, category: 'rude' }).success).toBe(false);
    expect(createReportSchema.safeParse({ ...base, description: 'x'.repeat(2001) }).success).toBe(
      false,
    );
  });
});
