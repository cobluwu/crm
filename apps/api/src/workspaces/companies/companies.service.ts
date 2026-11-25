import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { withWorkspace } from '../../prisma/context';
import {
  CreateCompanyInput,
  UpdateCompanyInput,
  CompanyResponse,
  PaginatedResponse,
  FilterItem,
} from '@crm/shared';
import { validateCustomFields } from '../common/custom-fields.validator';
import { buildRecordQueries } from '../common/record-query.builder';

interface RawCompanyRow {
  id: string;
  workspaceId: string;
  name: string;
  domain: string | null;
  industry: string | null;
  employees: number | null;
  city: string | null;
  country: string | null;
  customFields: Record<string, unknown> | null;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
  peopleCount: number | null;
}

@Injectable()
export class CompaniesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    userId: string,
    workspaceId: string,
    options: {
      limit: number;
      offset: number;
      search?: string;
      sortBy: string;
      sortOrder: 'asc' | 'desc';
      filters?: FilterItem[];
    },
  ): Promise<PaginatedResponse<CompanyResponse>> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      // 1. Fetch active field definitions for companies to validate filters/sort
      const activeDefs = await tx.fieldDefinition.findMany({
        where: { workspaceId, object: 'company', archivedAt: null },
      });

      // 2. Build parameterized queries
      const { itemsQuery, countQuery } = buildRecordQueries({
        objectType: 'company',
        workspaceId,
        limit: options.limit,
        offset: options.offset,
        search: options.search,
        sortBy: options.sortBy,
        sortOrder: options.sortOrder,
        filters: options.filters,
        activeDefinitions: activeDefs,
      });

      // 3. Execute queries
      const [items, countResult] = await Promise.all([
        tx.$queryRaw<RawCompanyRow[]>(itemsQuery),
        tx.$queryRaw<[{ count: number }]>(countQuery),
      ]);

      const total = countResult[0]?.count ?? 0;

      const data: CompanyResponse[] = items.map((c) => ({
        id: c.id,
        workspaceId: c.workspaceId,
        name: c.name,
        domain: c.domain,
        industry: c.industry,
        employees: c.employees,
        city: c.city,
        country: c.country,
        customFields: (c.customFields as Record<string, unknown>) ?? {},
        createdBy: c.createdBy,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
        peopleCount: c.peopleCount ?? 0,
      }));

      return {
        data,
        total,
        limit: options.limit,
        offset: options.offset,
      };
    });
  }

  async getById(
    userId: string,
    workspaceId: string,
    id: string,
  ): Promise<CompanyResponse> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      const company = await tx.company.findFirst({
        where: { id, workspaceId, deletedAt: null },
        include: {
          _count: {
            select: { people: { where: { deletedAt: null } } },
          },
        },
      });

      if (!company) {
        throw new NotFoundException('Company not found');
      }

      return {
        id: company.id,
        workspaceId: company.workspaceId,
        name: company.name,
        domain: company.domain,
        industry: company.industry,
        employees: company.employees,
        city: company.city,
        country: company.country,
        customFields: (company.customFields as Record<string, unknown>) ?? {},
        createdBy: company.createdBy,
        createdAt: company.createdAt,
        updatedAt: company.updatedAt,
        peopleCount: company._count?.people ?? 0,
      };
    });
  }

  async create(
    userId: string,
    workspaceId: string,
    input: CreateCompanyInput,
  ): Promise<CompanyResponse> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      // 1. Validate custom fields against active definitions
      const activeDefs = await tx.fieldDefinition.findMany({
        where: { workspaceId, object: 'company' },
      });
      const rawValidated = validateCustomFields(
        input.custom_fields,
        activeDefs,
      );
      const validatedCustomFields: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(rawValidated)) {
        if (v !== null && v !== undefined) {
          validatedCustomFields[k] = v;
        }
      }

      // 2. Check for duplicate name among active companies
      const existing = await tx.company.findFirst({
        where: {
          workspaceId,
          name: { equals: input.name, mode: 'insensitive' },
          deletedAt: null,
        },
      });
      if (existing) {
        throw new ConflictException(
          `A company with the name "${input.name}" already exists in this workspace`,
        );
      }

      try {
        const created = await tx.company.create({
          data: {
            workspace: { connect: { id: workspaceId } },
            name: input.name,
            domain: input.domain ?? null,
            industry: input.industry ?? null,
            employees: input.employees ?? null,
            city: input.city ?? null,
            country: input.country ?? null,
            customFields: validatedCustomFields as Prisma.InputJsonValue,
            creator: { connect: { id: userId } },
          },
        });

        return {
          id: created.id,
          workspaceId: created.workspaceId,
          name: created.name,
          domain: created.domain,
          industry: created.industry,
          employees: created.employees,
          city: created.city,
          country: created.country,
          customFields:
            (created.customFields as Record<string, unknown>) ?? {},
          createdBy: created.createdBy,
          createdAt: created.createdAt,
          updatedAt: created.updatedAt,
          peopleCount: 0,
        };
      } catch (err: unknown) {
        const error = err as { code?: string };
        if (error.code === 'P2002' || error.code === '23505') {
          throw new ConflictException(
            `A company with the name "${input.name}" already exists in this workspace`,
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
    input: UpdateCompanyInput,
  ): Promise<CompanyResponse> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      const existing = await tx.company.findFirst({
        where: { id, workspaceId, deletedAt: null },
      });
      if (!existing) {
        throw new NotFoundException('Company not found');
      }

      // Check duplicate name if name changed
      if (input.name && input.name.toLowerCase() !== existing.name.toLowerCase()) {
        const dup = await tx.company.findFirst({
          where: {
            workspaceId,
            name: { equals: input.name, mode: 'insensitive' },
            deletedAt: null,
            id: { not: id },
          },
        });
        if (dup) {
          throw new ConflictException(
            `A company with the name "${input.name}" already exists in this workspace`,
          );
        }
      }

      let updatedCustomFields: Record<string, unknown> | undefined;
      if (input.custom_fields !== undefined) {
        const activeDefs = await tx.fieldDefinition.findMany({
          where: { workspaceId, object: 'company' },
        });
        const currentCustomFields =
          (existing.customFields as Record<string, unknown>) ?? {};
        const incoming = validateCustomFields(input.custom_fields, activeDefs);
        const merged: Record<string, unknown> = { ...currentCustomFields };
        for (const [k, v] of Object.entries(incoming)) {
          if (v === null || v === undefined) {
            delete merged[k];
          } else {
            merged[k] = v;
          }
        }
        updatedCustomFields = merged;
      }

      try {
        const updated = await tx.company.update({
          where: { id },
          data: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.domain !== undefined ? { domain: input.domain ?? null } : {}),
            ...(input.industry !== undefined ? { industry: input.industry ?? null } : {}),
            ...(input.employees !== undefined ? { employees: input.employees ?? null } : {}),
            ...(input.city !== undefined ? { city: input.city ?? null } : {}),
            ...(input.country !== undefined ? { country: input.country ?? null } : {}),
            ...(updatedCustomFields !== undefined
              ? { customFields: updatedCustomFields as Prisma.InputJsonValue }
              : {}),
          },
        });

        const peopleCount = await tx.person.count({
          where: { companyId: id, workspaceId, deletedAt: null },
        });

        return {
          id: updated.id,
          workspaceId: updated.workspaceId,
          name: updated.name,
          domain: updated.domain,
          industry: updated.industry,
          employees: updated.employees,
          city: updated.city,
          country: updated.country,
          customFields:
            (updated.customFields as Record<string, unknown>) ?? {},
          createdBy: updated.createdBy,
          createdAt: updated.createdAt,
          updatedAt: updated.updatedAt,
          peopleCount,
        };
      } catch (err: unknown) {
        const error = err as { code?: string };
        if (error.code === 'P2002' || error.code === '23505') {
          throw new ConflictException(
            `A company with the name "${input.name}" already exists in this workspace`,
          );
        }
        throw err;
      }
    });
  }

  async softDelete(
    userId: string,
    workspaceId: string,
    id: string,
  ): Promise<{ success: boolean }> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      // Serialize with deal/pipeline/contact mutations to prevent TOCTOU & lock-order deadlocks
      await tx.$executeRaw`
        SELECT pg_advisory_xact_lock(hashtextextended('pipelines:' || ${workspaceId}, 0))
      `;

      const [company] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id
        FROM companies
        WHERE workspace_id = ${workspaceId}::uuid
          AND id = ${id}::uuid
          AND deleted_at IS NULL
        FOR UPDATE
      `;
      if (!company) {
        throw new NotFoundException('Company not found');
      }

      const now = new Date();

      // Soft delete company and nullify company_id on linked people in the same transaction
      await tx.company.update({
        where: { id },
        data: { deletedAt: now },
      });

      await tx.person.updateMany({
        where: { companyId: id, workspaceId, deletedAt: null },
        data: { companyId: null },
      });

      await tx.deal.updateMany({
        where: { companyId: id, workspaceId, deletedAt: null },
        data: { companyId: null },
      });

      return { success: true };
    });
  }

  async bulkSoftDelete(
    userId: string,
    workspaceId: string,
    ids: string[],
  ): Promise<{ deleted: number }> {
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > 100) {
      throw new BadRequestException('ids must be an array of 1 to 100 UUIDs');
    }

    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      // Serialize with deal/pipeline/contact mutations to prevent TOCTOU & lock-order deadlocks
      await tx.$executeRaw`
        SELECT pg_advisory_xact_lock(hashtextextended('pipelines:' || ${workspaceId}, 0))
      `;

      const lockedCompanies = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id
        FROM companies
        WHERE workspace_id = ${workspaceId}::uuid
          AND id = ANY(${ids}::uuid[])
          AND deleted_at IS NULL
        ORDER BY id ASC
        FOR UPDATE
      `;
      if (lockedCompanies.length === 0) {
        return { deleted: 0 };
      }

      const lockedIds = lockedCompanies.map((c) => c.id);
      const now = new Date();

      // Only delete companies belonging to this workspace and currently not deleted
      const updated = await tx.company.updateMany({
        where: {
          id: { in: lockedIds },
          workspaceId,
          deletedAt: null,
        },
        data: { deletedAt: now },
      });

      // Nullify company_id on their people and deals in the same transaction
      await tx.person.updateMany({
        where: {
          companyId: { in: lockedIds },
          workspaceId,
          deletedAt: null,
        },
        data: { companyId: null },
      });

      await tx.deal.updateMany({
        where: {
          companyId: { in: lockedIds },
          workspaceId,
          deletedAt: null,
        },
        data: { companyId: null },
      });

      return { deleted: updated.count };
    });
  }
}
