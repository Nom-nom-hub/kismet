import { describe, expect, it } from 'vitest';
import { hasAdminPermission, permissionsForRole, ADMIN_PERMISSIONS } from '@kismet/shared';
import { stripAdminBase, matchRoute } from '../lib/router';
import {
  humanize,
  nextStatuses,
  plural,
  shortId,
  statusTone,
  summarizeMetadata,
} from '../lib/format';

describe('admin router helpers', () => {
  it('strips the /admin mount prefix', () => {
    expect(stripAdminBase('/admin')).toBe('/');
    expect(stripAdminBase('/admin/')).toBe('/');
    expect(stripAdminBase('/admin/cases')).toBe('/cases');
    expect(stripAdminBase('/admin/cases/abc')).toBe('/cases/abc');
    expect(stripAdminBase('/cases')).toBe('/cases');
  });

  it('matches literal and parameterised paths', () => {
    expect(matchRoute('/cases', '/cases')).toEqual({});
    expect(matchRoute('/cases/123', '/cases/:id')).toEqual({ id: '123' });
    expect(matchRoute('/cases/123/notes', '/cases/:id')).toBeNull();
    expect(matchRoute('/users/a%20b', '/users/:id')).toEqual({ id: 'a b' });
    expect(matchRoute('/events/abc', '/events/:id')).toEqual({ id: 'abc' });
  });
});

describe('admin permission matrix', () => {
  it('gives moderators everything except oversight write and metrics read', () => {
    const moderator = permissionsForRole('moderator');
    expect(moderator).toContain('moderation:write');
    expect(moderator).toContain('appeals:write');
    expect(moderator).toContain('audit:read');
    expect(moderator).not.toContain('oversight:write');
    expect(moderator).not.toContain('metrics:read');

    const admin = permissionsForRole('admin');
    expect(admin).toEqual(expect.arrayContaining([...ADMIN_PERMISSIONS]));
    for (const permission of ADMIN_PERMISSIONS) {
      expect(hasAdminPermission('admin', permission)).toBe(true);
      expect(hasAdminPermission('super_admin', permission)).toBe(true);
      expect(hasAdminPermission('member', permission)).toBe(false);
    }
    expect(hasAdminPermission('moderator', 'oversight:write')).toBe(false);
    expect(hasAdminPermission('moderator', 'metrics:read')).toBe(false);
  });
});

describe('admin formatting helpers', () => {
  it('formats statuses, metadata, and transitions for the console', () => {
    expect(humanize('feature_restriction')).toBe('Feature restriction');
    expect(humanize(null)).toBe('—');
    expect(shortId('1234567890abcdef', 8)).toBe('12345678');
    expect(plural(1, 'report')).toBe('1 report');
    expect(plural(3, 'report')).toBe('3 reports');
    expect(statusTone('open')).toBe('warning');
    expect(statusTone('overturned')).toBe('danger');
    expect(statusTone('closed')).toBe('neutral');
    expect(nextStatuses('open')).toContain('triaged');
    expect(nextStatuses('closed')).toEqual([]);
    expect(summarizeMetadata({ reason: 'Spam', count: 2, empty: '' })).toBe(
      'reason: Spam · count: 2',
    );
  });
});
