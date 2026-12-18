import { describe, expect, it } from 'vitest';
import { formatDatabaseError, redactSensitiveText } from '../error-format.js';

function drizzleLikeError(query: string, params: string, cause: unknown): Error {
  const error = new Error(`Failed query: ${query}\nparams: ${params}`);
  (error as Error & { cause?: unknown }).cause = cause;
  return error;
}

describe('formatDatabaseError', () => {
  it('shows the driver cause message, code, detail and constraint and drops query params', () => {
    const cause = Object.assign(
      new Error(
        'character with byte sequence 0xf0 0x9f 0x94 0xa5 in encoding "UTF8" has no equivalent in encoding "WIN1252"',
      ),
      {
        code: '22P05',
        detail: 'Reaction emoji must be representable in the database encoding',
        constraint: 'message_reactions_emoji_length',
        table: 'message_reactions',
        column: 'emoji',
      },
    );
    const text = formatDatabaseError(
      drizzleLikeError(
        'insert into "message_reactions" ("message_id", "user_id", "emoji") values ($1, $2, $3)',
        'mira@kismet.local,secret-password-hash,🔥',
        cause,
      ),
    );
    expect(text).toContain('Failed query: insert into "message_reactions"');
    expect(text).not.toContain('mira@kismet.local');
    expect(text).not.toContain('secret-password-hash');
    expect(text).toContain('cause: character with byte sequence');
    expect(text).toContain('code=22P05');
    expect(text).toContain('detail: Reaction emoji must be representable');
    expect(text).toContain('constraint: message_reactions_emoji_length');
    expect(text).toContain('table: message_reactions');
    expect(text).toContain('column: emoji');
  });

  it('redacts connection URLs and passwords and handles plain driver errors', () => {
    expect(redactSensitiveText('connect postgresql://kismet:secret@db:5432/kismet now')).toBe(
      'connect postgresql://[redacted] now',
    );
    expect(redactSensitiveText('password=topsecret&user=mira')).toBe(
      'password=[redacted]&user=mira',
    );
    const text = formatDatabaseError(
      Object.assign(new Error('password authentication failed'), {
        code: '28P01',
        detail: 'password=topsecret',
      }),
    );
    expect(text).toContain('password authentication failed [code=28P01]');
    expect(text).toContain('password=[redacted]');
    expect(text).not.toContain('topsecret');
  });

  it('never returns an empty string for unknown values', () => {
    expect(formatDatabaseError(undefined)).toBe('Unknown error');
    expect(formatDatabaseError('plain text failure')).toBe('plain text failure');
  });
});
