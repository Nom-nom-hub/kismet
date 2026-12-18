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
if old not in t:
    raise SystemExit('old audit SQL block not found')
p.write_text(t.replace(old, new, 1))
print('patched screenshot seed SQL')
