import { describe, expect, it } from 'vitest';
import {
  conversationChannel,
  matchChannel,
  parseRealtimeEnvelope,
  roomChannel,
  userChannel,
} from '../index.js';

const ID = '11111111-1111-4111-8111-111111111111';

describe('parseRealtimeEnvelope', () => {
  it('accepts a well-formed envelope', () => {
    const result = parseRealtimeEnvelope({ event: 'match.skip', id: 'abc-12345678', payload: {} });
    expect(result.ok).toBe(true);
  });

  it('accepts dotted and underscored event names', () => {
    expect(parseRealtimeEnvelope({ event: 'room.leave' }).ok).toBe(true);
    expect(parseRealtimeEnvelope({ event: 'signal_ice' }).ok).toBe(true);
  });

  it('rejects malformed events, uppercase names and deep nesting', () => {
    expect(parseRealtimeEnvelope(null).ok).toBe(false);
    expect(parseRealtimeEnvelope({ event: 'Room.Join' }).ok).toBe(false);
    expect(parseRealtimeEnvelope({ event: 'a.b.c.d' }).ok).toBe(false);
    expect(parseRealtimeEnvelope({ event: 'x' }).ok).toBe(false);
    expect(parseRealtimeEnvelope({ event: 'match.skip', id: 'short' }).ok).toBe(false);
  });

  it('reports readable issue paths', () => {
    const result = parseRealtimeEnvelope({ event: 'Bad Name' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues[0]).toMatch(/^event:/);
  });
});

describe('channel names', () => {
  it('builds prefixed, lower-cased channel names', () => {
    expect(userChannel(ID.toUpperCase())).toBe(`user:${ID}`);
    expect(conversationChannel(ID)).toBe(`conversation:${ID}`);
    expect(roomChannel(ID)).toBe(`room:${ID}`);
    expect(matchChannel(ID)).toBe(`match:${ID}`);
  });

  it('rejects non-UUID ids to prevent channel injection', () => {
    expect(() => userChannel('user:other')).toThrow(/UUID/);
    expect(() => roomChannel('room:1:extra')).toThrow(/UUID/);
    expect(() => conversationChannel('')).toThrow(/UUID/);
  });
});
