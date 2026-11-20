import { z } from 'zod';

export const registerSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Invalid email address')
    .max(254, 'Email must not exceed 254 characters'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password must not exceed 128 characters'),
  name: z
    .string()
    .trim()
    .min(1, 'Name is required')
    .max(100, 'Name must not exceed 100 characters'),
  workspaceName: z
    .string()
    .trim()
    .min(1, 'Workspace name must not be empty')
    .max(100, 'Workspace name must not exceed 100 characters')
    .optional(),
});

export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Invalid email address')
    .max(254, 'Email must not exceed 254 characters'),
  password: z
    .string()
    .min(1, 'Password is required')
    .max(128, 'Password must not exceed 128 characters'),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const userResponseSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  email: z.string().email(),
  createdAt: z.string().datetime().or(z.date()),
});

export type UserResponse = z.infer<typeof userResponseSchema>;

export const authResponseSchema = z.object({
  user: userResponseSchema,
  workspace: z
    .object({
      id: z.string().uuid(),
      name: z.string(),
      slug: z.string(),
      role: z.enum(['owner', 'admin', 'member']).optional(),
    })
    .optional(),
});

export type AuthResponse = z.infer<typeof authResponseSchema>;

export const workspaceMembershipSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  role: z.enum(['owner', 'admin', 'member']),
});

export type WorkspaceMembership = z.infer<typeof workspaceMembershipSchema>;

export const meUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string().email(),
});

export type MeUser = z.infer<typeof meUserSchema>;

export const meResponseSchema = z.object({
  user: meUserSchema,
  workspaces: z.array(workspaceMembershipSchema),
});

export type MeResponse = z.infer<typeof meResponseSchema>;
