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
import { CompaniesService } from './companies.service';
import { AuthGuard } from '../../auth/guards/auth.guard';
import {
  WorkspaceMemberGuard,
  WorkspaceRequest,
} from '../guards/workspace-member.guard';
import {
  createCompanySchema,
  updateCompanySchema,
  bulkDeleteSchema,
  filterItemSchema,
  CreateCompanyInput,
  UpdateCompanyInput,
  BulkDeleteInput,
  CompanyResponse,
  PaginatedResponse,
  FilterItem,
} from '@crm/shared';

@Controller('workspaces/:workspaceId/companies')
export class CompaniesController {
  constructor(private readonly companiesService: CompaniesService) {}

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
  ): Promise<PaginatedResponse<CompanyResponse>> {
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

    return this.companiesService.list(req.user.id, workspaceId, {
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
  ): Promise<CompanyResponse> {
    const parse = createCompanySchema.safeParse(body);
    if (!parse.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        details: parse.error.flatten().fieldErrors,
      });
    }

    return this.companiesService.create(
      req.user.id,
      workspaceId,
      parse.data as CreateCompanyInput,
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

    return this.companiesService.bulkSoftDelete(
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
  ): Promise<CompanyResponse> {
    return this.companiesService.getById(req.user.id, workspaceId, id);
  }

  @Patch(':id')
  @UseGuards(AuthGuard, WorkspaceMemberGuard)
  async update(
    @Param('workspaceId') workspaceId: string,
    @Param('id') id: string,
    @Req() req: WorkspaceRequest,
    @Body() body: unknown,
  ): Promise<CompanyResponse> {
    const parse = updateCompanySchema.safeParse(body);
    if (!parse.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        details: parse.error.flatten().fieldErrors,
      });
    }

    return this.companiesService.update(
      req.user.id,
      workspaceId,
      id,
      parse.data as UpdateCompanyInput,
    );
  }

  @Delete(':id')
  @UseGuards(AuthGuard, WorkspaceMemberGuard)
  async softDelete(
    @Param('workspaceId') workspaceId: string,
    @Param('id') id: string,
    @Req() req: WorkspaceRequest,
  ): Promise<{ success: boolean }> {
    return this.companiesService.softDelete(req.user.id, workspaceId, id);
  }
}
