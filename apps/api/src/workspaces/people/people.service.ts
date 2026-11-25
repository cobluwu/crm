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
  CreatePersonInput,
  UpdatePersonInput,
  PersonResponse,
  PaginatedResponse,
  FilterItem,
} from '@crm/shared';
import { validateCustomFields } from '../common/custom-fields.validator';
import { buildRecordQueries } from '../common/record-query.builder';

interface RawPersonRow {
  id: string;
  workspaceId: string;
  firstName: string;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  jobTitle: string | null;
  city: string | null;
  companyId: string | null;
  customFields: Record<string, unknown> | null;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
  comp_id: string | null;
  comp_name: string | null;
  comp_domain: string | null;
}

@Injectable()
export class PeopleService {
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
  ): Promise<PaginatedResponse<PersonResponse>> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      // 1. Fetch active field definitions for people to validate filters/sort
      const activeDefs = await tx.fieldDefinition.findMany({
        where: { workspaceId, object: 'person', archivedAt: null },
      });

      // 2. Build parameterized queries
      const { itemsQuery, countQuery } = buildRecordQueries({
        objectType: 'person',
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
        tx.$queryRaw<RawPersonRow[]>(itemsQuery),
        tx.$queryRaw<[{ count: number }]>(countQuery),
      ]);

      const total = countResult[0]?.count ?? 0;

      const data: PersonResponse[] = items.map((p) => ({
        id: p.id,
        workspaceId: p.workspaceId,
        firstName: p.firstName,
        lastName: p.lastName,
        email: p.email,
        phone: p.phone,
        jobTitle: p.jobTitle,
        city: p.city,
        companyId: p.companyId,
        company: p.comp_id
          ? {
              id: p.comp_id,
              name: p.comp_name ?? '',
              domain: p.comp_domain,
            }
          : null,
        customFields: (p.customFields as Record<string, unknown>) ?? {},
        createdBy: p.createdBy,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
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
  ): Promise<PersonResponse> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      const person = await tx.person.findFirst({
        where: { id, workspaceId, deletedAt: null },
        include: {
          company: {
            select: {
              id: true,
              name: true,
              domain: true,
              deletedAt: true,
            },
          },
        },
      });

      if (!person) {
        throw new NotFoundException('Person not found');
      }

      // Do not return company details if company is soft-deleted
      const linkedCompany =
        person.company && !person.company.deletedAt
          ? {
              id: person.company.id,
              name: person.company.name,
              domain: person.company.domain,
            }
          : null;

      return {
        id: person.id,
        workspaceId: person.workspaceId,
        firstName: person.firstName,
        lastName: person.lastName,
        email: person.email,
        phone: person.phone,
        jobTitle: person.jobTitle,
        city: person.city,
        companyId: linkedCompany ? person.companyId : null,
        company: linkedCompany,
        customFields:
          (person.customFields as Record<string, unknown>) ?? {},
        createdBy: person.createdBy,
        createdAt: person.createdAt,
        updatedAt: person.updatedAt,
      };
    });
  }

  async create(
    userId: string,
    workspaceId: string,
    input: CreatePersonInput,
  ): Promise<PersonResponse> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      // 1. Validate custom fields against active definitions
      const activeDefs = await tx.fieldDefinition.findMany({
        where: { workspaceId, object: 'person' },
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

      // 2. Validate linked company if provided
      let linkedCompany: { id: string; name: string; domain: string | null } | null = null;
      if (input.company_id) {
        const company = await tx.company.findFirst({
          where: {
            id: input.company_id,
            workspaceId,
            deletedAt: null,
          },
        });
        if (!company) {
          throw new BadRequestException(
            'Referenced company does not exist in this workspace',
          );
        }
        linkedCompany = {
          id: company.id,
          name: company.name,
          domain: company.domain,
        };
      }

      // 3. Check duplicate email in this workspace
      if (input.email) {
        const existing = await tx.person.findFirst({
          where: {
            workspaceId,
            email: { equals: input.email, mode: 'insensitive' },
            deletedAt: null,
          },
        });
        if (existing) {
          throw new ConflictException(
            `A person with email "${input.email}" already exists in this workspace`,
          );
        }
      }

      try {
        const created = await tx.person.create({
          data: {
            workspace: { connect: { id: workspaceId } },
            firstName: input.first_name,
            lastName: input.last_name ?? null,
            email: input.email ?? null,
            phone: input.phone ?? null,
            jobTitle: input.job_title ?? null,
            city: input.city ?? null,
            company: input.company_id
              ? { connect: { workspaceId_id: { workspaceId, id: input.company_id } } }
              : undefined,
            customFields: validatedCustomFields as Prisma.InputJsonValue,
            creator: { connect: { id: userId } },
          },
        });

        return {
          id: created.id,
          workspaceId: created.workspaceId,
          firstName: created.firstName,
          lastName: created.lastName,
          email: created.email,
          phone: created.phone,
          jobTitle: created.jobTitle,
          city: created.city,
          companyId: created.companyId,
          company: linkedCompany,
          customFields:
            (created.customFields as Record<string, unknown>) ?? {},
          createdBy: created.createdBy,
          createdAt: created.createdAt,
          updatedAt: created.updatedAt,
        };
      } catch (err: unknown) {
        const error = err as { code?: string };
        if (error.code === 'P2002' || error.code === '23505') {
          throw new ConflictException(
            `A person with email "${input.email}" already exists in this workspace`,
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
    input: UpdatePersonInput,
  ): Promise<PersonResponse> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      const existing = await tx.person.findFirst({
        where: { id, workspaceId, deletedAt: null },
      });
      if (!existing) {
        throw new NotFoundException('Person not found');
      }

      // Check linked company if updating company_id
      if (input.company_id !== undefined && input.company_id !== null) {
        const company = await tx.company.findFirst({
          where: {
            id: input.company_id,
            workspaceId,
            deletedAt: null,
          },
        });
        if (!company) {
          throw new BadRequestException(
            'Referenced company does not exist in this workspace',
          );
        }
      }

      // Check duplicate email
      if (
        input.email &&
        input.email.toLowerCase() !== existing.email?.toLowerCase()
      ) {
        const dup = await tx.person.findFirst({
          where: {
            workspaceId,
            email: { equals: input.email, mode: 'insensitive' },
            deletedAt: null,
            id: { not: id },
          },
        });
        if (dup) {
          throw new ConflictException(
            `A person with email "${input.email}" already exists in this workspace`,
          );
        }
      }

      let updatedCustomFields: Record<string, unknown> | undefined;
      if (input.custom_fields !== undefined) {
        const activeDefs = await tx.fieldDefinition.findMany({
          where: { workspaceId, object: 'person' },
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
        const updated = await tx.person.update({
          where: { id },
          data: {
            ...(input.first_name !== undefined ? { firstName: input.first_name } : {}),
            ...(input.last_name !== undefined ? { lastName: input.last_name ?? null } : {}),
            ...(input.email !== undefined ? { email: input.email ?? null } : {}),
            ...(input.phone !== undefined ? { phone: input.phone ?? null } : {}),
            ...(input.job_title !== undefined ? { jobTitle: input.job_title ?? null } : {}),
            ...(input.city !== undefined ? { city: input.city ?? null } : {}),
            ...(input.company_id !== undefined
              ? input.company_id
                ? { company: { connect: { workspaceId_id: { workspaceId, id: input.company_id } } } }
                : { company: { disconnect: true } }
              : {}),
            ...(updatedCustomFields !== undefined
              ? { customFields: updatedCustomFields as Prisma.InputJsonValue }
              : {}),
          },
          include: {
            company: {
              select: {
                id: true,
                name: true,
                domain: true,
                deletedAt: true,
              },
            },
          },
        });

        const linkedCompany =
          updated.company && !updated.company.deletedAt
            ? {
                id: updated.company.id,
                name: updated.company.name,
                domain: updated.company.domain,
              }
            : null;

        return {
          id: updated.id,
          workspaceId: updated.workspaceId,
          firstName: updated.firstName,
          lastName: updated.lastName,
          email: updated.email,
          phone: updated.phone,
          jobTitle: updated.jobTitle,
          city: updated.city,
          companyId: linkedCompany ? updated.companyId : null,
          company: linkedCompany,
          customFields:
            (updated.customFields as Record<string, unknown>) ?? {},
          createdBy: updated.createdBy,
          createdAt: updated.createdAt,
          updatedAt: updated.updatedAt,
        };
      } catch (err: unknown) {
        const error = err as { code?: string };
        if (error.code === 'P2002' || error.code === '23505') {
          throw new ConflictException(
            `A person with email "${input.email}" already exists in this workspace`,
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

      const [person] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id
        FROM people
        WHERE workspace_id = ${workspaceId}::uuid
          AND id = ${id}::uuid
          AND deleted_at IS NULL
        FOR UPDATE
      `;
      if (!person) {
        throw new NotFoundException('Person not found');
      }

      await tx.person.update({
        where: { id },
        data: { deletedAt: new Date() },
      });

      await tx.dealPerson.deleteMany({
        where: { workspaceId, personId: id },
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

      const lockedPeople = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id
        FROM people
        WHERE workspace_id = ${workspaceId}::uuid
          AND id = ANY(${ids}::uuid[])
          AND deleted_at IS NULL
        ORDER BY id ASC
        FOR UPDATE
      `;
      if (lockedPeople.length === 0) {
        return { deleted: 0 };
      }

      const lockedIds = lockedPeople.map((p) => p.id);
      const now = new Date();

      const updated = await tx.person.updateMany({
        where: {
          id: { in: lockedIds },
          workspaceId,
          deletedAt: null,
        },
        data: { deletedAt: now },
      });

      await tx.dealPerson.deleteMany({
        where: {
          workspaceId,
          personId: { in: lockedIds },
        },
      });

      return { deleted: updated.count };
    });
  }
}
