import { PrismaClient, Prisma } from '@prisma/client';
import { isValidUuid } from '../common/utils/uuid';

export interface UserContext {
  userId: string;
}

export interface WorkspaceContext extends UserContext {
  workspaceId: string;
}

function validateUuid(val: string, name: string): void {
  if (!isValidUuid(val)) {
    throw new Error(`Invalid UUID provided for ${name}: "${val}"`);
  }
}

/**
 * Executes a callback within a transaction scoped strictly to app.user_id.
 * Used for pre-workspace actions like listing memberships, workspaces, or creating a workspace.
 */
export async function withUser<T>(
  prisma: PrismaClient,
  context: UserContext,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  validateUuid(context.userId, 'userId');

  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.$executeRaw`
      SELECT set_config('app.user_id', ${context.userId}, true);
    `;
    return fn(tx);
  });
}

/**
 * Executes a callback within a transaction scoped to a user and workspace.
 * First sets app.user_id, verifies membership via is_workspace_member, throws Forbidden if invalid,
 * and only then sets app.workspace_id.
 *
 * This is the ONLY supported path to access tenant data tables.
 */
export async function withWorkspace<T>(
  prisma: PrismaClient,
  context: WorkspaceContext,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  validateUuid(context.userId, 'userId');
  validateUuid(context.workspaceId, 'workspaceId');

  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    // 1. Set app.user_id
    await tx.$executeRaw`
      SELECT set_config('app.user_id', ${context.userId}, true);
    `;

    // 2. Verify membership before granting workspace context
    const [result] = await tx.$queryRaw<[{ is_workspace_member: boolean }]>`
      SELECT is_workspace_member(${context.workspaceId}::uuid, ${context.userId}::uuid);
    `;

    if (!result?.is_workspace_member) {
      throw new Error(
        `Forbidden: User ${context.userId} is not a member of workspace ${context.workspaceId}`,
      );
    }

    // 3. Grant workspace context
    await tx.$executeRaw`
      SELECT set_config('app.workspace_id', ${context.workspaceId}, true);
    `;

    return fn(tx);
  });
}
