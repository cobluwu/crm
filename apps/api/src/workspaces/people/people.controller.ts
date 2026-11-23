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
import { PeopleService } from './people.service';
import { AuthGuard } from '../../auth/guards/auth.guard';
import {
  WorkspaceMemberGuard,
  WorkspaceRequest,
} from '../guards/workspace-member.guard';
import {
  createPersonSchema,
  updatePersonSchema,
  bulkDeleteSchema,
  filterItemSchema,
  CreatePersonInput,
  UpdatePersonInput,
  BulkDeleteInput,
  PersonResponse,
  PaginatedResponse,
  FilterItem,
} from '@crm/shared';

@Controller('workspaces/:workspaceId/people')
export class PeopleController {
  constructor(private readonly peopleService: PeopleService) {}

  @Get()
  @UseGuards(AuthGuard, WorkspaceMemberGuard)
  async list(
    @Param('workspaceId') workspaceId: string,
    @Req() req: WorkspaceRequest,
    @Query('limit') limit = '25',
    @Query('offset') offset = '0',
    @Query('search') search?: string,
    @Query('sort_by') sortBy = 'created_at',
    @Query('sort_order') sortOrder: 'asc' | 'desc' = 'desc',
    @Query('filters') filters?: string,
  ): Promise<PaginatedResponse<PersonResponse>> {
    let parsedFilters: FilterItem[] | undefined;
    if (filters) {
      try {
        const raw = typeof filters === 'string' ? JSON.parse(filters) : filters;
        const arr = Array.isArray(raw) ? raw : [raw];
        parsedFilters = arr.map((f) => filterItemSchema.parse(f));
      } catch {
        throw new BadRequestException(
          'Invalid filters format: must be JSON array of filter items',
        );
      }
    }

    const numLimit = parseInt(limit, 10);
    const numOffset = parseInt(offset, 10);

    return this.peopleService.list(req.user.id, workspaceId, {
      limit: isNaN(numLimit) ? 25 : numLimit,
      offset: isNaN(numOffset) ? 0 : numOffset,
      search,
      sortBy,
      sortOrder: sortOrder === 'asc' ? 'asc' : 'desc',
      filters: parsedFilters,
    });
  }

  @Post()
  @UseGuards(AuthGuard, WorkspaceMemberGuard)
  async create(
    @Param('workspaceId') workspaceId: string,
    @Req() req: WorkspaceRequest,
    @Body() body: unknown,
  ): Promise<PersonResponse> {
    const parse = createPersonSchema.safeParse(body);
    if (!parse.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        details: parse.error.flatten().fieldErrors,
      });
    }

    return this.peopleService.create(
      req.user.id,
      workspaceId,
      parse.data as CreatePersonInput,
    );
  }

  @Post('bulk-delete')
  @UseGuards(AuthGuard, WorkspaceMemberGuard)
  async bulkDelete(
    @Param('workspaceId') workspaceId: string,
    @Req() req: WorkspaceRequest,
    @Body() body: unknown,
  ): Promise<{ deleted: number }> {
    const parse = bulkDeleteSchema.safeParse(body);
    if (!parse.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        details: parse.error.flatten().fieldErrors,
      });
    }

    return this.peopleService.bulkSoftDelete(
      req.user.id,
      workspaceId,
      (parse.data as BulkDeleteInput).ids,
    );
  }

  @Get(':id')
  @UseGuards(AuthGuard, WorkspaceMemberGuard)
  async getById(
    @Param('workspaceId') workspaceId: string,
    @Param('id') id: string,
    @Req() req: WorkspaceRequest,
  ): Promise<PersonResponse> {
    return this.peopleService.getById(req.user.id, workspaceId, id);
  }

  @Patch(':id')
  @UseGuards(AuthGuard, WorkspaceMemberGuard)
  async update(
    @Param('workspaceId') workspaceId: string,
    @Param('id') id: string,
    @Req() req: WorkspaceRequest,
    @Body() body: unknown,
  ): Promise<PersonResponse> {
    const parse = updatePersonSchema.safeParse(body);
    if (!parse.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        details: parse.error.flatten().fieldErrors,
      });
    }

    return this.peopleService.update(
      req.user.id,
      workspaceId,
      id,
      parse.data as UpdatePersonInput,
    );
  }

  @Delete(':id')
  @UseGuards(AuthGuard, WorkspaceMemberGuard)
  async softDelete(
    @Param('workspaceId') workspaceId: string,
    @Param('id') id: string,
    @Req() req: WorkspaceRequest,
  ): Promise<{ success: boolean }> {
    return this.peopleService.softDelete(req.user.id, workspaceId, id);
  }
}
