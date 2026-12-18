import { z } from 'zod';
import { CASE_STATUSES, REPORT_CATEGORY_IDS } from '@kismet/moderation';
import { loginSchema } from './identity.js';
import { uuidSchema } from './primitives.js';

export const adminLoginSchema = loginSchema;
export type AdminLoginInput = z.infer<typeof adminLoginSchema>;

export const adminReasonSchema = z.object({
  reason: z.string().trim().min(3, 'Give a reason').max(500),
});
export type AdminReasonInput = z.infer<typeof adminReasonSchema>;

export const adminCasesQuerySchema = z.object({
  status: z.enum(CASE_STATUSES).optional(),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
  category: z.enum(REPORT_CATEGORY_IDS).optional(),
  assigned: z.enum(['any', 'me', 'unassigned']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type AdminCasesQuery = z.infer<typeof adminCasesQuerySchema>;

export const adminUsersQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  role: z.enum(['member', 'moderator', 'admin', 'super_admin']).optional(),
  status: z.enum(['active', 'suspended', 'deactivated', 'pending_deletion', 'deleted']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type AdminUsersQuery = z.infer<typeof adminUsersQuerySchema>;

export const adminOversightListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.string().trim().max(32).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type AdminOversightListQuery = z.infer<typeof adminOversightListQuerySchema>;

export const adminAuditLogQuerySchema = z.object({
  actor: z.string().trim().max(100).optional(),
  target: z.string().trim().max(100).optional(),
  action: z.string().trim().max(100).optional(),
  entityType: z.string().trim().max(100).optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});
export type AdminAuditLogQuery = z.infer<typeof adminAuditLogQuerySchema>;

export const adminRoomParamsSchema = z.object({ id: uuidSchema });
export const adminUserIdParamsSchema = z.object({ id: uuidSchema });
