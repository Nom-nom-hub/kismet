import { describe, expect, it } from 'vitest';
import {
  REPORT_CATEGORIES,
  REPORT_CATEGORY_IDS,
  defaultPriorityForCategory,
  escalatePriority,
  getReportCategory,
  isReportCategory,
} from '../index.js';

describe('report taxonomy', () => {
  it('has unique category ids that match the exported id list', () => {
    const ids = REPORT_CATEGORIES.map((category) => category.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...REPORT_CATEGORY_IDS]).toEqual(ids);
  });

  it('includes the four categories the directive names', () => {
    for (const id of ['harassment', 'impersonation', 'spam', 'suspicious_behavior']) {
      expect(isReportCategory(id)).toBe(true);
    }
    expect(isReportCategory('not_a_category')).toBe(false);
  });

  it('returns default priority by category', () => {
    expect(defaultPriorityForCategory('sexual_content')).toBe('urgent');
    expect(defaultPriorityForCategory('spam')).toBe('medium');
    expect(defaultPriorityForCategory('other')).toBe('low');
  });

  it('throws for an unknown category lookup', () => {
    // @ts-expect-error testing runtime guard
    expect(() => getReportCategory('nope')).toThrow(/Unknown report category/);
  });

  it('escalates priority but never lowers it', () => {
    expect(escalatePriority('low', 'high')).toBe('high');
    expect(escalatePriority('urgent', 'medium')).toBe('urgent');
    expect(escalatePriority('medium', 'medium')).toBe('medium');
  });
});
