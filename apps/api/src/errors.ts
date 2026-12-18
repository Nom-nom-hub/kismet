import {
  ERROR_CODES,
  HTTP_STATUS_BY_ERROR_CODE,
  errorEnvelope,
  type ErrorCode,
  type ErrorDetail,
  type ErrorEnvelope,
} from '@kismet/shared';
import { formatZodIssues } from '@kismet/validation';
import type { z } from 'zod';

/** Application error carried through Fastify to the central error handler. */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly statusCode: number;
  readonly details?: ErrorDetail[] | Record<string, unknown>;

  constructor(code: ErrorCode, message: string, details?: ErrorDetail[] | Record<string, unknown>) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = HTTP_STATUS_BY_ERROR_CODE[code];
    this.details = details;
  }
}

const STATUS_TO_CODE: Record<number, ErrorCode> = {
  400: ERROR_CODES.BAD_REQUEST,
  401: ERROR_CODES.UNAUTHENTICATED,
  403: ERROR_CODES.FORBIDDEN,
  404: ERROR_CODES.NOT_FOUND,
  409: ERROR_CODES.CONFLICT,
  413: ERROR_CODES.PAYLOAD_TOO_LARGE,
  415: ERROR_CODES.UNSUPPORTED_MEDIA_TYPE,
  429: ERROR_CODES.RATE_LIMITED,
  503: ERROR_CODES.SERVICE_UNAVAILABLE,
};

/** Parses untrusted input with a Zod schema or throws a VALIDATION_ERROR AppError. */
export function parseOrThrow<Schema extends z.ZodType>(
  schema: Schema,
  input: unknown,
): z.infer<Schema> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new AppError(
      ERROR_CODES.VALIDATION_ERROR,
      'The request contains invalid input.',
      formatZodIssues(result.error),
    );
  }
  return result.data;
}

export interface ErrorLike {
  code?: unknown;
  statusCode?: unknown;
  message?: unknown;
  validation?: unknown;
  details?: unknown;
}

/**
 * Converts any thrown value into the public error envelope.
 * Internal details of 5xx errors are never exposed to clients.
 */
export function toErrorEnvelope(error: ErrorLike, requestId: string): ErrorEnvelope {
  if (error instanceof AppError) {
    return errorEnvelope({
      code: error.code,
      message: error.message,
      details: error.details,
      requestId,
    });
  }

  const statusCode = typeof error.statusCode === 'number' ? error.statusCode : 500;

  if (statusCode >= 500) {
    return errorEnvelope({
      code: ERROR_CODES.INTERNAL_ERROR,
      message: 'An unexpected error occurred. Please try again.',
      requestId,
    });
  }

  const code = STATUS_TO_CODE[statusCode] ?? ERROR_CODES.BAD_REQUEST;
  let message = 'The request could not be processed.';
  if (
    typeof error.message === 'string' &&
    error.message.length > 0 &&
    error.message.length <= 200
  ) {
    message = error.message;
  }
  return errorEnvelope({ code, message, requestId });
}

export { ERROR_CODES };
