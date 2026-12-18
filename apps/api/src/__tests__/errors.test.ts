import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AppError, parseOrThrow, toErrorEnvelope } from '../errors.js';

describe('parseOrThrow', () => {
  const schema = z.object({ name: z.string().min(3) });

  it('returns parsed data on success', () => {
    expect(parseOrThrow(schema, { name: 'Mira', extra: true })).toEqual({ name: 'Mira' });
  });

  it('throws a VALIDATION_ERROR AppError with field details', () => {
    try {
      parseOrThrow(schema, { name: 'x' });
      expect.unreachable('should throw');
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      const appError = error as AppError;
      expect(appError.code).toBe('VALIDATION_ERROR');
      expect(appError.statusCode).toBe(400);
      expect(appError.details).toEqual([
        expect.objectContaining({ path: 'name', code: 'too_small' }),
      ]);
    }
  });
});

describe('toErrorEnvelope', () => {
  it('keeps AppError codes, messages and details', () => {
    const envelope = toErrorEnvelope(
      new AppError('CONFLICT', 'Already exists', [{ path: 'username', message: 'Taken' }]),
      'req-1',
    );
    expect(envelope).toEqual({
      error: {
        code: 'CONFLICT',
        message: 'Already exists',
        details: [{ path: 'username', message: 'Taken' }],
        requestId: 'req-1',
      },
    });
  });

  it('hides internal messages for 5xx errors', () => {
    const secret = 'connection to postgres://user:pw@db failed';
    const envelope = toErrorEnvelope({ statusCode: 500, message: secret }, 'req-2');
    expect(envelope.error.code).toBe('INTERNAL_ERROR');
    expect(envelope.error.message).not.toContain('postgres');
    expect(envelope.error.requestId).toBe('req-2');
  });

  it('maps framework status codes to error codes', () => {
    expect(
      toErrorEnvelope({ statusCode: 413, message: 'Request body is too large' }, 'r').error,
    ).toMatchObject({
      code: 'PAYLOAD_TOO_LARGE',
      message: 'Request body is too large',
    });
    expect(toErrorEnvelope({ statusCode: 429 }, 'r').error.code).toBe('RATE_LIMITED');
    expect(toErrorEnvelope({}, 'r').error.code).toBe('INTERNAL_ERROR');
  });
});
