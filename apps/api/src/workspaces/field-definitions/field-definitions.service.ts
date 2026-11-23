import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { withWorkspace } from '../../prisma/context';
import {
  CreateFieldDefinitionInput,
  UpdateFieldDefinitionInput,
  ReorderFieldDefinitionsInput,
  FieldDefinitionResponse,
  FieldObjectType,
  FieldType,
} from '@crm/shared';

@Injectable()
export class FieldDefinitionsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    userId: string,
    workspaceId: string,
    object?: FieldObjectType,
    includeArchived = false,
  ): Promise<FieldDefinitionResponse[]> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      const defs = await tx.fieldDefinition.findMany({
        where: {
          workspaceId,
          ...(object ? { object } : {}),
          ...(!includeArchived ? { archivedAt: null } : {}),
        },
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
      });

      return defs.map((d) => ({
        id: d.id,
        workspaceId: d.workspaceId,
        object: d.object as FieldObjectType,
        key: d.key,
        label: d.label,
        type: d.type as FieldType,
        options: Array.isArray(d.options) ? (d.options as string[]) : null,
        position: d.position,
        createdAt: d.createdAt,
        archivedAt: d.archivedAt,
      }));
    });
  }

  async getById(
    userId: string,
    workspaceId: string,
    id: string,
  ): Promise<FieldDefinitionResponse> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      const d = await tx.fieldDefinition.findFirst({
        where: { id, workspaceId, archivedAt: null },
      });

      if (!d) {
        throw new NotFoundException('Field definition not found');
      }

      return {
        id: d.id,
        workspaceId: d.workspaceId,
        object: d.object as FieldObjectType,
        key: d.key,
        label: d.label,
        type: d.type as FieldType,
        options: Array.isArray(d.options) ? (d.options as string[]) : null,
        position: d.position,
        createdAt: d.createdAt,
        archivedAt: d.archivedAt,
      };
    });
  }

  async create(
    userId: string,
    workspaceId: string,
    input: CreateFieldDefinitionInput,
  ): Promise<FieldDefinitionResponse> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      // 1. Check if key already exists (active OR archived)
      const existing = await tx.fieldDefinition.findFirst({
        where: { workspaceId, object: input.object, key: input.key },
      });
      if (existing) {
        throw new ConflictException(
          `Field with key "${input.key}" already exists in this workspace`,
        );
      }

      // 2. Enforce max 100 active field definitions per object per workspace
      const activeCount = await tx.fieldDefinition.count({
        where: { workspaceId, object: input.object, archivedAt: null },
      });
      if (activeCount >= 100) {
        throw new BadRequestException(
          'Maximum limit of 100 custom fields per object reached',
        );
      }

      // 3. Determine position
      const position = input.position !== undefined ? input.position : activeCount;

      try {
        const created = await tx.fieldDefinition.create({
          data: {
            workspaceId,
            object: input.object,
            key: input.key,
            label: input.label,
            type: input.type,
            options: input.options ?? undefined,
            position,
          },
        });

        return {
          id: created.id,
          workspaceId: created.workspaceId,
          object: created.object as FieldObjectType,
          key: created.key,
          label: created.label,
          type: created.type as FieldType,
          options: Array.isArray(created.options)
            ? (created.options as string[])
            : null,
          position: created.position,
          createdAt: created.createdAt,
          archivedAt: created.archivedAt,
        };
      } catch (err: unknown) {
        const error = err as { code?: string };
        if (error.code === 'P2002' || error.code === '23505') {
          throw new ConflictException(
            `Field with key "${input.key}" already exists in this workspace`,
          );
        }
        throw err;
      }
    });
  }

  async update(
    userId: string,
    workspaceId: string,
    id: string,
    input: UpdateFieldDefinitionInput,
  ): Promise<FieldDefinitionResponse> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      const fieldDef = await tx.fieldDefinition.findFirst({
        where: { id, workspaceId, archivedAt: null },
      });
      if (!fieldDef) {
        throw new NotFoundException('Field definition not found');
      }

      // If attempting to change type, check if any records have data for this key
      if (input.type && input.type !== fieldDef.type) {
        const tableName = fieldDef.object === 'company' ? 'companies' : 'people';
        const hasData = await tx.$queryRawUnsafe<{ count: number }[]>(
          `SELECT 1 as count FROM ${tableName} WHERE workspace_id = $1::uuid AND deleted_at IS NULL AND custom_fields ? $2 LIMIT 1`,
          workspaceId,
          fieldDef.key,
        );

        if (hasData && hasData.length > 0) {
          throw new ConflictException(
            'Cannot change field type because existing records contain data for this field',
          );
        }
      }

      const updated = await tx.fieldDefinition.update({
        where: { id },
        data: {
          ...(input.label !== undefined ? { label: input.label } : {}),
          ...(input.type !== undefined ? { type: input.type } : {}),
          ...(input.options !== undefined ? { options: input.options ?? undefined } : {}),
          ...(input.position !== undefined ? { position: input.position } : {}),
        },
      });

      return {
        id: updated.id,
        workspaceId: updated.workspaceId,
        object: updated.object as FieldObjectType,
        key: updated.key,
        label: updated.label,
        type: updated.type as FieldType,
        options: Array.isArray(updated.options)
          ? (updated.options as string[])
          : null,
        position: updated.position,
        createdAt: updated.createdAt,
        archivedAt: updated.archivedAt,
      };
    });
  }

  async archive(
    userId: string,
    workspaceId: string,
    id: string,
  ): Promise<{ success: boolean; id: string; archivedAt: Date }> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      const fieldDef = await tx.fieldDefinition.findFirst({
        where: { id, workspaceId, archivedAt: null },
      });
      if (!fieldDef) {
        throw new NotFoundException('Field definition not found');
      }

      const now = new Date();
      await tx.fieldDefinition.update({
        where: { id },
        data: { archivedAt: now },
      });

      return {
        success: true,
        id,
        archivedAt: now,
      };
    });
  }

  async reorder(
    userId: string,
    workspaceId: string,
    input: ReorderFieldDefinitionsInput,
  ): Promise<FieldDefinitionResponse[]> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      const existing = await tx.fieldDefinition.findMany({
        where: {
          id: { in: input.ids },
          workspaceId,
          object: input.object,
          archivedAt: null,
        },
      });

      if (existing.length !== input.ids.length) {
        throw new BadRequestException(
          'All field definition IDs must belong to this workspace and object',
        );
      }

      for (let i = 0; i < input.ids.length; i++) {
        await tx.fieldDefinition.update({
          where: { id: input.ids[i] },
          data: { position: i },
        });
      }

      const allOrdered = await tx.fieldDefinition.findMany({
        where: {
          workspaceId,
          object: input.object,
          archivedAt: null,
        },
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
      });

      return allOrdered.map((d) => ({
        id: d.id,
        workspaceId: d.workspaceId,
        object: d.object as FieldObjectType,
        key: d.key,
        label: d.label,
        type: d.type as FieldType,
        options: Array.isArray(d.options) ? (d.options as string[]) : null,
        position: d.position,
        createdAt: d.createdAt,
        archivedAt: d.archivedAt,
      }));
    });
  }
}
