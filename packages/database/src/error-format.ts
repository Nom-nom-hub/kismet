/**
 * Formats database and driver errors for local CLI output. The top-level Drizzle message
 * contains the SQL and parameter placeholders only; the real PostgreSQL error lives in the
 * driver `cause` (message, SQLSTATE code, detail, constraint, table, column). We print that
 * cause and drop the `params:` line, then redact connection URLs and passwords so local logs
 * never contain credentials or seeded personal data.
 */

interface ErrorFields {
  message?: string;
  code?: string;
  detail?: string;
  constraint?: string;
  table?: string;
  column?: string;
  schema?: string;
}

const MAX_CAUSE_DEPTH = 5;

const DRIVER_FIELD_NAMES = ['code', 'detail', 'constraint', 'table', 'column', 'schema'] as const;

const REDACTED_DETAIL_FIELDS = ['detail', 'constraint', 'table', 'column', 'schema'] as const;

/** Removes credentials and password values from free-form error text. */
export function redactSensitiveText(text: string): string {
  return text
    .replace(/\b(postgres(?:ql)?:\/\/)[^\s"'`]+/gi, '$1[redacted]')
    .replace(/\b(password(?:_hash)?\s*[=:]\s*)[^\s&,;'"`]+/gi, '$1[redacted]');
}

function pickFields(value: object): ErrorFields {
  const record = value as Record<string, unknown>;
  const fields: ErrorFields = {};
  if (typeof record.message === 'string') fields.message = record.message;
  for (const key of DRIVER_FIELD_NAMES) {
    const raw = record[key];
    if (typeof raw === 'string' && raw.length > 0) {
      fields[key] = raw;
    } else if (typeof raw === 'number' && key === 'code') {
      fields.code = String(raw);
    }
  }
  return fields;
}

function asErrorFields(value: unknown): ErrorFields | null {
  if (value instanceof Error) return pickFields(value);
  if (typeof value === 'object' && value !== null) return pickFields(value);
  if (typeof value === 'string' && value.length > 0) return { message: value };
  return null;
}

function formatNode(fields: ErrorFields, depth: number): string[] {
  const lines: string[] = [];
  // Drizzle appends `\nparams: ...` to failed queries. Drop it: seed/account parameters can
  // contain emails and password hashes.
  const message = redactSensitiveText((fields.message ?? '').replace(/\nparams:[\s\S]*$/, ''))
    .trim()
    .replace(/\n/g, '\n  ');
  const meta: string[] = [];
  if (fields.code) meta.push(`code=${fields.code}`);
  const prefix = depth === 0 ? '' : 'cause: ';
  if (message.length > 0) {
    lines.push(`${prefix}${message}${meta.length > 0 ? ` [${meta.join(', ')}]` : ''}`);
  } else if (meta.length > 0) {
    lines.push(`${prefix}${meta.join(', ')}`);
  }
  for (const key of REDACTED_DETAIL_FIELDS) {
    const value = fields[key];
    if (value) lines.push(`  ${key}: ${redactSensitiveText(value)}`);
  }
  return lines;
}

/** Returns a multi-line, secret-free description of a database error and its cause chain. */
export function formatDatabaseError(error: unknown): string {
  const lines: string[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth += 1) {
    const fields = asErrorFields(current);
    if (!fields) break;
    const nodeLines = formatNode(fields, depth);
    const firstLine = nodeLines[0];
    if (firstLine && !lines.includes(firstLine)) lines.push(...nodeLines);
    if (typeof current === 'object' && current !== null && 'cause' in current) {
      const next = (current as { cause?: unknown }).cause;
      if (next === current || next === undefined || next === null) break;
      current = next;
    } else {
      break;
    }
  }
  return lines.length > 0 ? lines.join('\n') : 'Unknown error';
}
