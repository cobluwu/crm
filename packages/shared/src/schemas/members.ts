import { z } from 'zod';
import { workspaceRoleSchema } from './workspaces';

export const updateMemberRoleSchema = z.object({
  role: z.enum(['owner', 'admin', 'member']),
});

export type UpdateMemberRoleInput = z.infer<typeof updateMemberRoleSchema>;

export const memberResponseSchema = z.object({
  userId: z.string().uuid(),
  workspaceId: z.string().uuid(),
  role: workspaceRoleSchema,
  createdAt: z.string().datetime().or(z.date()),
  user: z.object({
    id: z.string().uuid(),
    name: z.string(),
    email: z.string().email(),
  }),
});

export type MemberResponse = z.infer<typeof memberResponseSchema>;
