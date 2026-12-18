from pathlib import Path

p = Path('e2e/screenshots-admin.ts')
t = p.read_text()
old = """         ($1, 'moderator', 'moderation.case_assigned', 'moderation_case', $2, jsonb_build_object('assignedModeratorId', $1::text, 'targetUserId', $3::text), now() - interval '4 hours 30 minutes'),
         ($1, 'moderator', 'moderation.note_added', 'moderation_case', $2, jsonb_build_object('noteId', $4::text, 'targetUserId', $3::text), now() - interval '4 hours'),
         ($1, 'moderator', 'moderation.enforce', 'moderation_case', $2, jsonb_build_object('actionId', $5::text, 'restrictionId', $6::text, 'targetUserId', $3::text, 'type', 'feature_restriction'), now() - interval '3 hours'),
         ($1, 'moderator', 'restriction.create', 'account_restriction', $6, jsonb_build_object('userId', $3::text, 'type', 'feature_restriction', 'scopes', jsonb_build_array('messaging', 'discovery')), now() - interval '3 hours'),
         ($3, 'member', 'appeal.submit', 'appeal', $7, jsonb_build_object('restrictionId', $6::text, 'caseId', $2::text), now() - interval '90 minutes')"""
new = """         ($1::uuid, 'moderator', 'moderation.case_assigned', 'moderation_case', $2::uuid, jsonb_build_object('assignedModeratorId', ($1::uuid)::text, 'targetUserId', ($3::uuid)::text), now() - interval '4 hours 30 minutes'),
         ($1::uuid, 'moderator', 'moderation.note_added', 'moderation_case', $2::uuid, jsonb_build_object('noteId', ($4::uuid)::text, 'targetUserId', ($3::uuid)::text), now() - interval '4 hours'),
         ($1::uuid, 'moderator', 'moderation.enforce', 'moderation_case', $2::uuid, jsonb_build_object('actionId', ($5::uuid)::text, 'restrictionId', ($6::uuid)::text, 'targetUserId', ($3::uuid)::text, 'type', 'feature_restriction'), now() - interval '3 hours'),
         ($1::uuid, 'moderator', 'restriction.create', 'account_restriction', $6::uuid, jsonb_build_object('userId', ($3::uuid)::text, 'type', 'feature_restriction', 'scopes', jsonb_build_array('messaging', 'discovery')), now() - interval '3 hours'),
         ($3::uuid, 'member', 'appeal.submit', 'appeal', $7::uuid, jsonb_build_object('restrictionId', ($6::uuid)::text, 'caseId', ($2::uuid)::text), now() - interval '90 minutes')"""
if old in t:
    t = t.replace(old, new, 1)

old_cookie = """  await page.close();

  // Moderator-only views: operational overview without metrics and the role-denied screen.
  const moderatorPage = await context.newPage();"""
new_cookie = """  await page.close();

  // Moderator-only views: operational overview without metrics and the role-denied screen.
  await context.clearCookies();
  const moderatorPage = await context.newPage();"""
if old_cookie not in t:
    raise SystemExit('cookie block not found')
t = t.replace(old_cookie, new_cookie, 1)
p.write_text(t)
print('patched screenshots-admin.ts')

f = Path('e2e/admin-flow.spec.ts')
s = f.read_text()
s = s.replace("await expect(page.getByText(APPEAL_CASE_SUMMARY)).toBeVisible();", "await expect(page.getByText(APPEAL_CASE_SUMMARY).first()).toBeVisible();")
s = s.replace("await expect(page.getByText(APPEAL_RESTRICTION_REASON)).toBeVisible();", "await expect(page.getByText(APPEAL_RESTRICTION_REASON).first()).toBeVisible();")
s = s.replace("await expect(page.getByText(APPEAL_REASON)).toBeVisible();", "await expect(page.getByText(APPEAL_REASON).first()).toBeVisible();")
f.write_text(s)
print('patched admin-flow.spec.ts')
