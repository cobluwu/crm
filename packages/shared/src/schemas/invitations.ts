import { z } from 'zod';

export const invitationRoleSchema = z.enum(['admin', 'member']);
export type InvitationRole = z.infer<typeof invitationRoleSchema>;

export const createInvitationSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Invalid email address')
    .max(254, 'Email must not exceed 254 characters'),
  role: invitationRoleSchema.default('member'),
});

export type CreateInvitationInput = z.infer<typeof createInvitationSchema>;

export const acceptInvitationSchema = z.object({
  token: z.string().trim().min(1, 'Token is required'),
});

export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;

export const invitationResponseSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  email: z.string().email(),
  role: invitationRoleSchema,
  expiresAt: z.string().datetime().or(z.date()),
  acceptedAt: z.string().datetime().or(z.date()).nullable().optional(),
  invitedBy: z.string().uuid(),
  createdAt: z.string().datetime().or(z.date()).optional(),
});

export type InvitationResponse = z.infer<typeof invitationResponseSchema>;

export const createInvitationResponseSchema = invitationResponseSchema.extend({
  inviteLink: z.string(),
});

export type CreateInvitationResponse = z.infer<
  typeof createInvitationResponseSchema
>;
