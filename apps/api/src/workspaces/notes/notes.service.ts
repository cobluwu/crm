import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { Prisma, Note, WorkspaceRole } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { withWorkspace } from '../../prisma/context';
import {
  CreateNoteInput,
  UpdateNoteInput,
  ListNotesQuery,
  NoteResponse,
  PaginatedResponse,
} from '@crm/shared';

function toNoteResponse(note: Note): NoteResponse {
  return {
    id: note.id,
    workspaceId: note.workspaceId,
    dealId: note.dealId,
    personId: note.personId,
    companyId: note.companyId,
    body: note.body,
    createdBy: note.createdBy,
    creatorDisplayName: note.creatorDisplayName,
    createdAt: note.createdAt.toISOString(),
    updatedAt: note.updatedAt.toISOString(),
  };
}

function buildNoteSnippet(body: string): string {
  return body.length > 160 ? `${body.slice(0, 157)}...` : body;
}

@Injectable()
export class NotesService {
  constructor(private readonly prisma: PrismaService) {}

  private async assertActiveParent(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    target: {
      dealId?: string | null;
      personId?: string | null;
      companyId?: string | null;
    },
  ): Promise<void> {
    if (target.dealId) {
      const deal = await tx.deal.findFirst({
        where: { id: target.dealId, workspaceId, deletedAt: null },
        select: { id: true },
      });
      if (!deal) {
        throw new NotFoundException('Deal not found');
      }
      return;
    }

    if (target.personId) {
      const person = await tx.person.findFirst({
        where: { id: target.personId, workspaceId, deletedAt: null },
        select: { id: true },
      });
      if (!person) {
        throw new NotFoundException('Person not found');
      }
      return;
    }

    if (target.companyId) {
      const company = await tx.company.findFirst({
        where: { id: target.companyId, workspaceId, deletedAt: null },
        select: { id: true },
      });
      if (!company) {
        throw new NotFoundException('Company not found');
      }
    }
  }

  async list(
    userId: string,
    workspaceId: string,
    query: ListNotesQuery,
  ): Promise<PaginatedResponse<NoteResponse>> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      await this.assertActiveParent(tx, workspaceId, {
        dealId: query.deal_id,
        personId: query.person_id,
        companyId: query.company_id,
      });

      const where: Prisma.NoteWhereInput = {
        workspaceId,
        deletedAt: null,
        ...(query.deal_id ? { dealId: query.deal_id } : {}),
        ...(query.person_id ? { personId: query.person_id } : {}),
        ...(query.company_id ? { companyId: query.company_id } : {}),
      };

      const [rows, total] = await Promise.all([
        tx.note.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: query.limit,
          skip: query.offset,
        }),
        tx.note.count({ where }),
      ]);

      return {
        data: rows.map(toNoteResponse),
        total,
        limit: query.limit,
        offset: query.offset,
      };
    });
  }

  async create(
    userId: string,
    workspaceId: string,
    input: CreateNoteInput,
  ): Promise<NoteResponse> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      await this.assertActiveParent(tx, workspaceId, {
        dealId: input.deal_id,
        personId: input.person_id,
        companyId: input.company_id,
      });

      const actor = await tx.user.findUnique({
        where: { id: userId },
        select: { name: true },
      });
      const actorDisplayName = actor?.name ?? null;

      const created = await tx.note.create({
        data: {
          workspaceId,
          dealId: input.deal_id ?? null,
          personId: input.person_id ?? null,
          companyId: input.company_id ?? null,
          body: input.body,
          createdBy: userId,
          creatorDisplayName: actorDisplayName,
        },
      });

      await tx.activityEvent.create({
        data: {
          workspaceId,
          eventType: 'note_created',
          actorUserId: userId,
          actorDisplayName,
          dealId: created.dealId,
          personId: created.personId,
          companyId: created.companyId,
          noteId: created.id,
          metadata: {
            noteSnippet: buildNoteSnippet(created.body),
          } satisfies Record<string, string>,
        },
      });

      return toNoteResponse(created);
    });
  }

  async update(
    userId: string,
    workspaceId: string,
    workspaceRole: WorkspaceRole,
    noteId: string,
    input: UpdateNoteInput,
  ): Promise<NoteResponse> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      const existing = await tx.note.findFirst({
        where: { id: noteId, workspaceId, deletedAt: null },
      });
      if (!existing) {
        throw new NotFoundException('Note not found');
      }

      await this.assertActiveParent(tx, workspaceId, {
        dealId: existing.dealId,
        personId: existing.personId,
        companyId: existing.companyId,
      });

      if (workspaceRole === 'member' && existing.createdBy !== userId) {
        throw new ForbiddenException('Only the note author or an admin can edit this note');
      }

      const updated = await tx.note.update({
        where: { id: existing.id },
        data: { body: input.body },
      });

      return toNoteResponse(updated);
    });
  }

  async softDelete(
    userId: string,
    workspaceId: string,
    workspaceRole: WorkspaceRole,
    noteId: string,
  ): Promise<{ success: true }> {
    return withWorkspace(this.prisma, { userId, workspaceId }, async (tx) => {
      const existing = await tx.note.findFirst({
        where: { id: noteId, workspaceId, deletedAt: null },
      });
      if (!existing) {
        throw new NotFoundException('Note not found');
      }

      await this.assertActiveParent(tx, workspaceId, {
        dealId: existing.dealId,
        personId: existing.personId,
        companyId: existing.companyId,
      });

      if (workspaceRole === 'member' && existing.createdBy !== userId) {
        throw new ForbiddenException('Only the note author or an admin can delete this note');
      }

      await tx.note.update({
        where: { id: existing.id },
        data: { deletedAt: new Date() },
      });

      return { success: true };
    });
  }
}
