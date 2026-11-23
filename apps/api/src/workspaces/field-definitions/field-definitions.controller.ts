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
  BadRequestException,
} from '@nestjs/common';
import { FieldDefinitionsService } from './field-definitions.service';
import { AuthGuard } from '../../auth/guards/auth.guard';
import {
  WorkspaceMemberGuard,
  WorkspaceRequest,
} from '../guards/workspace-member.guard';
import { RolesGuard, Roles } from '../guards/roles.guard';
import {
  createFieldDefinitionSchema,
  updateFieldDefinitionSchema,
  reorderFieldDefinitionsSchema,
  CreateFieldDefinitionInput,
  UpdateFieldDefinitionInput,
  ReorderFieldDefinitionsInput,
  FieldDefinitionResponse,
  FieldObjectType,
} from '@crm/shared';

@Controller('workspaces/:workspaceId/field-definitions')
export class FieldDefinitionsController {
  constructor(
    private readonly fieldDefinitionsService: FieldDefinitionsService,
  ) {}

  @Get()
  @UseGuards(AuthGuard, WorkspaceMemberGuard)
  async list(
    @Param('workspaceId') workspaceId: string,
    @Req() req: WorkspaceRequest,
    @Query('object') object?: FieldObjectType,
    @Query('include_archived') includeArchived?: string,
  ): Promise<FieldDefinitionResponse[]> {
    return this.fieldDefinitionsService.list(
      req.user.id,
      workspaceId,
      object,
      includeArchived === 'true',
    );
  }

  @Post()
  @UseGuards(AuthGuard, WorkspaceMemberGuard, RolesGuard)
  @Roles('owner', 'admin')
  async create(
    @Param('workspaceId') workspaceId: string,
    @Req() req: WorkspaceRequest,
    @Body() body: unknown,
  ): Promise<FieldDefinitionResponse> {
    const parse = createFieldDefinitionSchema.safeParse(body);
    if (!parse.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        details: parse.error.flatten().fieldErrors,
      });
    }

    return this.fieldDefinitionsService.create(
      req.user.id,
      workspaceId,
      parse.data as CreateFieldDefinitionInput,
    );
  }

  @Post('reorder')
  @UseGuards(AuthGuard, WorkspaceMemberGuard, RolesGuard)
  @Roles('owner', 'admin')
  async reorder(
    @Param('workspaceId') workspaceId: string,
    @Req() req: WorkspaceRequest,
    @Body() body: unknown,
  ): Promise<FieldDefinitionResponse[]> {
    const parse = reorderFieldDefinitionsSchema.safeParse(body);
    if (!parse.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        details: parse.error.flatten().fieldErrors,
      });
    }

    return this.fieldDefinitionsService.reorder(
      req.user.id,
      workspaceId,
      parse.data as ReorderFieldDefinitionsInput,
    );
  }

  @Get(':id')
  @UseGuards(AuthGuard, WorkspaceMemberGuard)
  async getById(
    @Param('workspaceId') workspaceId: string,
    @Param('id') id: string,
    @Req() req: WorkspaceRequest,
  ): Promise<FieldDefinitionResponse> {
    return this.fieldDefinitionsService.getById(req.user.id, workspaceId, id);
  }

  @Patch(':id')
  @UseGuards(AuthGuard, WorkspaceMemberGuard, RolesGuard)
  @Roles('owner', 'admin')
  async update(
    @Param('workspaceId') workspaceId: string,
    @Param('id') id: string,
    @Req() req: WorkspaceRequest,
    @Body() body: unknown,
  ): Promise<FieldDefinitionResponse> {
    const parse = updateFieldDefinitionSchema.safeParse(body);
    if (!parse.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        details: parse.error.flatten().fieldErrors,
      });
    }

    return this.fieldDefinitionsService.update(
      req.user.id,
      workspaceId,
      id,
      parse.data as UpdateFieldDefinitionInput,
    );
  }

  @Delete(':id')
  @UseGuards(AuthGuard, WorkspaceMemberGuard, RolesGuard)
  @Roles('owner', 'admin')
  async archive(
    @Param('workspaceId') workspaceId: string,
    @Param('id') id: string,
    @Req() req: WorkspaceRequest,
  ): Promise<{ success: boolean; id: string; archivedAt: Date }> {
    return this.fieldDefinitionsService.archive(req.user.id, workspaceId, id);
  }
}
