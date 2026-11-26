import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Req,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { AuthGuard } from '../../auth/guards/auth.guard';
import {
  WorkspaceMemberGuard,
  WorkspaceRequest,
} from '../guards/workspace-member.guard';
import { NotesService } from './notes.service';
import { assertUuidParam, parseOrThrow } from '../common/validation.helpers';
import {
  createNoteSchema,
  updateNoteSchema,
  listNotesQuerySchema,
  NoteResponse,
  PaginatedResponse,
} from '@crm/shared';

@Controller('workspaces/:workspaceId/notes')
@UseGuards(AuthGuard, WorkspaceMemberGuard)
export class NotesController {
  constructor(private readonly notesService: NotesService) {}

  @Get()
  async list(
    @Param('workspaceId') workspaceId: string,
    @Req() req: WorkspaceRequest,
    @Query() rawQuery: Record<string, unknown>,
  ): Promise<PaginatedResponse<NoteResponse>> {
    assertUuidParam(workspaceId, 'workspace');
    const query = parseOrThrow(listNotesQuerySchema, rawQuery ?? {});
    return this.notesService.list(req.user.id, workspaceId, query);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Param('workspaceId') workspaceId: string,
    @Req() req: WorkspaceRequest,
    @Body() body: unknown,
  ): Promise<NoteResponse> {
    assertUuidParam(workspaceId, 'workspace');
    const input = parseOrThrow(createNoteSchema, body ?? {});
    return this.notesService.create(req.user.id, workspaceId, input);
  }

  @Patch(':noteId')
  async update(
    @Param('workspaceId') workspaceId: string,
    @Param('noteId') noteId: string,
    @Req() req: WorkspaceRequest,
    @Body() body: unknown,
  ): Promise<NoteResponse> {
    assertUuidParam(workspaceId, 'workspace');
    assertUuidParam(noteId, 'note');
    const input = parseOrThrow(updateNoteSchema, body ?? {});
    return this.notesService.update(
      req.user.id,
      workspaceId,
      req.workspace.role,
      noteId,
      input,
    );
  }

  @Delete(':noteId')
  async softDelete(
    @Param('workspaceId') workspaceId: string,
    @Param('noteId') noteId: string,
    @Req() req: WorkspaceRequest,
  ): Promise<{ success: true }> {
    assertUuidParam(workspaceId, 'workspace');
    assertUuidParam(noteId, 'note');
    return this.notesService.softDelete(
      req.user.id,
      workspaceId,
      req.workspace.role,
      noteId,
    );
  }
}
