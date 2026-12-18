import { describe, expect, it } from 'vitest';
import {
  activityListQuerySchema,
  circleLinkSchema,
  conversationPreferencesSchema,
  createCircleSchema,
  languageExchangePreferenceSchema,
  updateCircleSchema,
} from '../advanced.js';

describe('Phase 9 validation schemas', () => {
  it('applies safe defaults when creating a circle and enforces bounds', () => {
    const parsed = createCircleSchema.parse({ name: 'Film circle' });
    expect(parsed.joinPolicy).toBe('request');
    expect(parsed.maxMembers).toBe(12);
    expect(parsed.discoverable).toBe(true);
    expect(parsed.tags).toEqual([]);
    expect(createCircleSchema.safeParse({ name: 'x' }).success).toBe(false);
    expect(createCircleSchema.safeParse({ name: 'Film circle', maxMembers: 50 }).success).toBe(
      false,
    );
    expect(updateCircleSchema.safeParse({}).success).toBe(false);
  });

  it('requires exactly one link target for circle rooms or events', () => {
    const id = '00000000-0000-4000-8000-000000000001';
    expect(circleLinkSchema.safeParse({ roomId: id }).success).toBe(true);
    expect(circleLinkSchema.safeParse({ eventId: id }).success).toBe(true);
    expect(circleLinkSchema.safeParse({}).success).toBe(false);
    expect(circleLinkSchema.safeParse({ roomId: id, eventId: id }).success).toBe(false);
  });

  it('validates conversation preferences and language exchange', () => {
    const prefs = conversationPreferencesSchema.parse({ enabled: true });
    expect(prefs).toEqual({ enabled: true, topics: [], depth: 'medium' });
    expect(
      conversationPreferencesSchema.safeParse({
        enabled: true,
        topics: Array.from({ length: 9 }, (_, index) => `topic${index}`),
      }).success,
    ).toBe(false);
    expect(
      languageExchangePreferenceSchema.safeParse({
        enabled: true,
        nativeLanguage: 'en',
        learningLanguage: 'es',
      }).success,
    ).toBe(true);
    expect(
      languageExchangePreferenceSchema.safeParse({
        enabled: true,
        nativeLanguage: 'en',
        learningLanguage: 'en',
      }).success,
    ).toBe(false);
    expect(activityListQuerySchema.safeParse({ kind: 'event' }).success).toBe(true);
    expect(activityListQuerySchema.safeParse({ kind: 'dance' }).success).toBe(false);
  });
});
