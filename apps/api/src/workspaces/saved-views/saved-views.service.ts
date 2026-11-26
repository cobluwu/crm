import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  FieldDefinition,
  FieldType,
  Prisma,
  SavedView,
  SavedViewObjectType as PrismaSavedViewObjectType,
  SavedViewVisibility as PrismaSavedViewVisibility,
  WorkspaceRole,
} from '@prisma/client';
import {
  CreateSavedViewInput,
  DeleteSavedViewInput,
  ListFilterOp,
  ListSavedViewsQuery,
  parseSavedViewConfigForObject,
  SavedViewConfig,
  SavedViewObjectType,
  SavedViewResponse,
  UpdateSavedViewInput,
} from '@crm/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { withWorkspace } from '../../prisma/context';
import { buildRecordQueries } from '../common/record-query.builder';

interface LockedSavedViewRow {
  id: string;
  workspace_id: string;
  object_type: PrismaSavedViewObjectType;
  name: string;
  visibility: PrismaSavedViewVisibility;
  config: unknown;
  owner_user_id: string | null;
  creator_display_name: string | null;
  version: number;
}

const PERSON_CORE_COLUMNS = new Set([
  'firstName',
  'lastName',
  'email',
  'company',
  'phone',
  'jobTitle',
  'city',
  'createdAt',
]);

const COMPANY_CORE_COLUMNS = new Set([
  'name',
  'domain',
  'industry',
  'employees',
  'city',
  'country',
  'peopleCount',
  'createdAt',
]);

const DEAL_CORE_COLUMNS = new Set([
  'name',
  'stage',
  'pipeline',
  'amount',
  'expectedCloseDate',
  'closedAt',
  'owner',
  'company',
  'contacts',
  'lossReason',
  'createdAt',
  'updatedAt',
]);

const CUSTOM_FIELD_ALLOWED_OPS: Record<FieldType, readonly ListFilterOp[]> = {
  number: ['eq', 'neq', 'gt', 'lt', 'in', 'is_empty', 'is_not_empty'],
  currency: ['eq', 'neq', 'gt', 'lt', 'is_empty', 'is_not_empty'],
  date: ['eq', 'neq', 'gt', 'lt', 'in', 'is_empty', 'is_not_empty'],
  boolean: ['eq', 'neq', 'is_empty', 'is_not_empty'],
  select: ['eq', 'neq', 'in', 'is_empty', 'is_not_empty'],
  multi_select: ['eq', 'neq', 'contains', 'is_empty', 'is_not_empty'],
  text: ['eq', 'neq', 'contains', 'in', 'is_empty', 'is_not_empty'],
  email: ['eq', 'neq', 'contains', 'in', 'is_empty', 'is_not_empty'],
  phone: ['eq', 'neq', 'contains', 'in', 'is_empty', 'is_not_empty'],
  url: ['eq', 'neq', 'contains', 'in', 'is_empty', 'is_not_empty'],
};

function toSavedViewResponse(row: SavedView): SavedViewResponse {
  const configObj =
    row.config && typeof row.config === 'object' && !Array.isArray(row.config)
      ? (row.config as Record<string, unknown>)
      : {};

  return {
    id: row.id,
    workspaceId: row.workspaceId,
    objectType: row.objectType,
    name: row.name,
    visibility: row.visibility,
    config: configObj,
    ownerUserId: row.ownerUserId,
    creatorDisplayName: row.creatorDisplayName,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function isAdminOrOwner(role: WorkspaceRole): boolean {
  return role === 'owner' || role === 'admin';
}

@Injectable()
export class SavedViewsService {
  constructor(private readonly prisma: PrismaService) {}

  private async validateConfigAgainstWorkspace(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    objectType: SavedViewObjectType,
    rawConfig: unknown,
  ): Promise<SavedViewConfig> {
    const parsed = parseSavedViewConfigForObject(objectType, rawConfig);
    if (!parsed.success) {
      const flattened = parsed.error.flatten();
      throw new BadRequestException({
        message: 'Invalid saved view configuration',
        details: {
          fieldErrors: flattened.fieldErrors,
          ...(flattened.formErrors.length > 0
            ? { formErrors: flattened.formErrors }
            : {}),
        },
      });
    }

    const config = parsed.data;
    const activeDefinitions: FieldDefinition[] =
      objectType === 'deal'
        ? []
        : await tx.fieldDefinition.findMany({
            where: {
              workspaceId,
              object: objectType,
              archivedAt: null,
            },
          });

    // Reuse RecordQueryBuilder to enforce core/custom field whitelists,
    // sort field validation, and scalar/array type parsing.
    buildRecordQueries({
      objectType,
      workspaceId,
      limit: 1,
      offset: 0,
      search: config.search,
      sortBy: config.sort_by,
      sortOrder: config.sort_order,
      filters: config.filters,
      activeDefinitions,
    });

    // Enforce custom-field operator compatibility by FieldType
    if (activeDefinitions.length > 0 && config.filters.length > 0) {
      const defMap = new Map(activeDefinitions.map((d) => [d.key, d]));
      for (const filter of config.filters) {
        const customDef = defMap.get(filter.field);
        if (!customDef) continue;
        const allowedOps = CUSTOM_FIELD_ALLOWED_OPS[customDef.type];
        if (!allowedOps.includes(filter.op)) {
          throw new BadRequestException(
            `Operator "${filter.op}" is not supported for custom field "${filter.field}" of type "${customDef.type}"`,
          );
        }
      }
    }

    // Validate column_visibility keys against supported core + active custom columns
    if (config.column_visibility) {
      const allowedColumns = new Set(
        objectType === 'person'
          ? PERSON_CORE_COLUMNS
          : objectType === 'company'
            ? COMPANY_CORE_COLUMNS
            : DEAL_CORE_COLUMNS,
      );
      for (const def of activeDefinitions) {
        allowedColumns.add(`cf_${def.key}`);
      }
      for (const colKey of Object.keys(config.column_visibility)) {
        if (!allowedColumns.has(colKey)) {
          throw new BadRequestException(
            `Unsupported column visibility key "${colKey}" for "${objectType}" view`,
          );
        }
      }
    }

    // For deal views with a pipeline_id, ensure the pipeline belongs to the workspace and is active
    if (
      objectType === 'deal' &&
      'pipeline_id' in config &&
      config.pipeline_id
    ) {
      const pipeline = await tx.pipeline.findFirst({
        where: {
          id: config.pipeline_id,
          workspaceId,
          deletedAt: null,
        },
        select: { id: true },
      });
      if (!pipeline) {
        throw new BadRequestException(
          'Referenced pipeline does not exist or has been archived',
        );
      }
    }

    return config;
  }

  private async lockAccessibleViewOrThrow(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    userId: string,
    viewId: string,
  ): Promise<LockedSavedViewRow> {
    const [existing] = await tx.$queryRaw<LockedSavedViewRow[]>`
      SELECT
        id,
        workspace_id,
        object_type,
        name,
        visibility,
        config,
        owner_user_id,
        creator_display_name,
        version
      FROM saved_views
      WHERE workspace_id = ${workspaceId}::uuid
        AND id = ${viewId}::uuid
      FOR UPDATE
    `;

    if (
      !existing ||
      (existing.visibility === 'personal' && existing.owner_user_id !== userId)
    ) {
      throw new NotFoundException('Saved view not found');
    }

    return existing;
  }

  async list(
    userId: string,
    workspaceId: string,
    query: ListSavedViewsQuery,
  ): Promise<{ data: SavedViewResponse[] }> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      const rows = await tx.savedView.findMany({
        where: {
          workspaceId,
          objectType: query.object_type,
          OR: [
            { visibility: 'workspace' },
            { visibility: 'personal', ownerUserId: userId },
          ],
        },
        orderBy: [
          { visibility: 'desc' },
          { name: 'asc' },
          { createdAt: 'asc' },
          { id: 'asc' },
        ],
      });

      return {
        data: rows.map(toSavedViewResponse),
      };
    });
  }

  async getById(
    userId: string,
    workspaceId: string,
    viewId: string,
  ): Promise<SavedViewResponse> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      const row = await tx.savedView.findFirst({
        where: {
          id: viewId,
          workspaceId,
          OR: [
            { visibility: 'workspace' },
            { visibility: 'personal', ownerUserId: userId },
          ],
        },
      });

      if (!row) {
        throw new NotFoundException('Saved view not found');
      }

      return toSavedViewResponse(row);
    });
  }

  async create(
    userId: string,
    workspaceId: string,
    workspaceRole: WorkspaceRole,
    input: CreateSavedViewInput,
  ): Promise<SavedViewResponse> {
    if (input.visibility === 'workspace' && !isAdminOrOwner(workspaceRole)) {
      throw new ForbiddenException(
        'Only workspace admins or owners can create workspace saved views',
      );
    }

    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      const validatedConfig = await this.validateConfigAgainstWorkspace(
        tx,
        workspaceId,
        input.object_type,
        input.config,
      );

      const actor = await tx.user.findUnique({
        where: { id: userId },
        select: { name: true },
      });
      const creatorDisplayName = actor?.name?.trim() || 'Workspace member';

      const created = await tx.savedView.create({
        data: {
          workspaceId,
          objectType: input.object_type,
          name: input.name,
          visibility: input.visibility,
          config: validatedConfig as unknown as Prisma.InputJsonValue,
          ownerUserId: userId,
          creatorDisplayName,
          version: 1,
        },
      });

      return toSavedViewResponse(created);
    });
  }

  async update(
    userId: string,
    workspaceId: string,
    workspaceRole: WorkspaceRole,
    viewId: string,
    input: UpdateSavedViewInput,
  ): Promise<SavedViewResponse> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      const existing = await this.lockAccessibleViewOrThrow(
        tx,
        workspaceId,
        userId,
        viewId,
      );

      if (existing.visibility === 'workspace' && !isAdminOrOwner(workspaceRole)) {
        throw new ForbiddenException(
          'Only workspace admins or owners can modify workspace saved views',
        );
      }

      if (
        existing.visibility === 'personal' &&
        input.visibility === 'workspace' &&
        !isAdminOrOwner(workspaceRole)
      ) {
        throw new ForbiddenException(
          'Only workspace admins or owners can promote personal saved views to workspace visibility',
        );
      }

      if (
        existing.visibility === 'workspace' &&
        input.visibility === 'personal'
      ) {
        throw new BadRequestException(
          'Workspace saved views cannot be converted to personal views',
        );
      }

      if (existing.version !== input.expected_version) {
        throw new ConflictException({
          message: 'Saved view was modified concurrently; refresh and retry',
          details: { reason: 'STALE_VERSION' },
        });
      }

      let nextConfig: Prisma.InputJsonValue | undefined;
      if (input.config !== undefined) {
        const validatedConfig = await this.validateConfigAgainstWorkspace(
          tx,
          workspaceId,
          existing.object_type,
          input.config,
        );
        nextConfig = validatedConfig as unknown as Prisma.InputJsonValue;
      }

      const updateRes = await tx.savedView.updateMany({
        where: {
          id: existing.id,
          workspaceId,
          version: input.expected_version,
        },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.visibility !== undefined ? { visibility: input.visibility } : {}),
          ...(nextConfig !== undefined ? { config: nextConfig } : {}),
          version: existing.version + 1,
        },
      });

      if (updateRes.count !== 1) {
        throw new ConflictException({
          message: 'Saved view was modified concurrently; refresh and retry',
          details: { reason: 'STALE_VERSION' },
        });
      }

      const updated = await tx.savedView.findFirstOrThrow({
        where: { id: existing.id, workspaceId },
      });

      return toSavedViewResponse(updated);
    });
  }

  async delete(
    userId: string,
    workspaceId: string,
    workspaceRole: WorkspaceRole,
    viewId: string,
    input: DeleteSavedViewInput,
  ): Promise<{ success: true }> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      const existing = await this.lockAccessibleViewOrThrow(
        tx,
        workspaceId,
        userId,
        viewId,
      );

      if (existing.visibility === 'workspace' && !isAdminOrOwner(workspaceRole)) {
        throw new ForbiddenException(
          'Only workspace admins or owners can delete workspace saved views',
        );
      }

      if (existing.version !== input.expected_version) {
        throw new ConflictException({
          message: 'Saved view was modified concurrently; refresh and retry',
          details: { reason: 'STALE_VERSION' },
        });
      }

      const delRes = await tx.savedView.deleteMany({
        where: {
          id: existing.id,
          workspaceId,
          version: input.expected_version,
        },
      });

      if (delRes.count !== 1) {
        throw new ConflictException({
          message: 'Saved view was modified concurrently; refresh and retry',
          details: { reason: 'STALE_VERSION' },
        });
      }

      return { success: true };
    });
  }
}
