export type ClassValue = string | false | null | undefined | 0;

/** Joins class names and drops falsy values. Keeps JSX readable without a dependency. */
export function cn(...values: ClassValue[]): string {
  return values.filter(Boolean).join(' ');
}
