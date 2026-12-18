import { describe, expect, it } from 'vitest';
import { LIMITS } from '@kismet/shared';
import { directConversationKey, normalizeMessageBody } from '../index.js';

describe('normalizeMessageBody', () => {
  it('accepts ordinary text and trims the edges', () => {
    expect(normalizeMessageBody('  hello there  ')).toEqual({ ok: true, value: 'hello there' });
  });

  it('rejects empty or whitespace-only messages', () => {
    expect(normalizeMessageBody('')).toEqual({ ok: false, error: 'EMPTY' });
    expect(normalizeMessageBody(' \n\t ')).toEqual({ ok: false, error: 'EMPTY' });
  });

  it('strips control characters and normalizes line endings', () => {
    const result = normalizeMessageBody('a\u0000b\r\nc\u0007d');
    expect(result).toEqual({ ok: true, value: 'ab\ncd' });
  });

  it('collapses runs of blank lines and trailing spaces', () => {
    const result = normalizeMessageBody('line one   \n\n\n\nline two');
    expect(result).toEqual({ ok: true, value: 'line one\n\nline two' });
  });

  it('enforces the max length in code points', () => {
    const atLimit = '😀'.repeat(LIMITS.messageBodyMax);
    expect(normalizeMessageBody(atLimit).ok).toBe(true);
    const overLimit = '😀'.repeat(LIMITS.messageBodyMax + 1);
    expect(normalizeMessageBody(overLimit)).toEqual({ ok: false, error: 'TOO_LONG' });
  });
});

describe('directConversationKey', () => {
  const a = '11111111-1111-4111-8111-111111111111';
  const b = '22222222-2222-4222-8222-222222222222';

  it('is order-independent', () => {
    expect(directConversationKey(a, b)).toBe(directConversationKey(b, a));
    expect(directConversationKey(b, a)).toBe(`${a}:${b}`);
  });

  it('normalizes UUID case', () => {
    expect(directConversationKey(a.toUpperCase(), b)).toBe(`${a}:${b}`);
  });

  it('rejects self-conversations and non-UUID input', () => {
    expect(() => directConversationKey(a, a)).toThrow(/themselves/);
    expect(() => directConversationKey('alice', b)).toThrow(/expects two UUIDs/);
  });
});
