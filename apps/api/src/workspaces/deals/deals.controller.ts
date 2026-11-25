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
  BadRequestException,
} from '@nestjs/common';
import { DealsService } from './deals.service';
import { RecordFilterItem } from '../common/record-query.builder';
import { AuthGuard } from '../../auth/guards/auth.guard';
import {
  WorkspaceMemberGuard,
  WorkspaceRequest,
} from '../guards/workspace-member.guard';
import { isValidUuid } from '../../common/utils/uuid';
import {
  createDealSchema,
  updateDealSchema,
  moveDealSchema,
  deleteDealSchema,
  bulkDeleteDealsSchema,
  listDealsQuerySchema,
  addDealPersonSchema,
  updateDealPersonSchema,
  filterItemSchema,
  CreateDealInput,
  UpdateDealInput,
  MoveDealInput,
  DeleteDealInput,
  BulkDeleteDealsInput,
  AddDealPersonInput,
  UpdateDealPersonInput,
  DealResponse,
  DealContactSummary,
  DealStageHistoryResponse,
  PaginatedResponse,
} from '@crm/shared';

function assertUuidParam(value: string, label: string): void {
  if (!isValidUuid(value)) {
    throw new BadRequestException(`Invalid ${label} ID format`);
  }
}

function parseOrThrow<T>(
  schema: {
    safeParse: (
      data: unknown,
    ) =>
      | { success: true; data: T }
      | {
          success: false;
          error: { flatten: () => { fieldErrors: unknown; formErrors: unknown } };
        };
  },
  raw: unknown,
): T {
  const result = schema.safeParse(raw);
  if (!result.success) {
    const flattened = result.error.flatten();
    throw new BadRequestException({
      message: 'Validation failed',
      details: {
        fieldErrors: flattened.fieldErrors,
        ...(Array.isArray(flattened.formErrors) && flattened.formErrors.length > 0
          ? { formErrors: flattened.formErrors }
          : {}),
      },
    });
  }
  return result.data;
}

const MAX_DEAL_FILTERS = 25;

@Controller('workspaces/:workspaceId/deals')
export class DealsController {
  constructor(private readonly dealsService: DealsService) {}

  @Get()
  @UseGuards(AuthGuard, WorkspaceMemberGuard)
  async list(
    @Param('workspaceId') workspaceId: string,
    @Req() req: WorkspaceRequest,
    @Query() rawQuery: Record<string, unknown>,
  ): Promise<PaginatedResponse<DealResponse>> {
    const query = parseOrThrow(listDealsQuerySchema, rawQuery ?? {});

    const combinedFilters: RecordFilterItem[] = [];
    if (query.filters) {
      try {
        const raw =
          typeof query.filters === 'string'
            ? JSON.parse(query.filters)
            : query.filters;
        const arr = Array.isArray(raw) ? raw : [raw];
        for (const item of arr) {
          combinedFilters.push(filterItemSchema.parse(item));
        }
      } catch {
        throw new BadRequestException(
          'Invalid filters format: must be JSON array of filter items',
        );
      }
    }

    if (query.pipeline_id) {
      combinedFilters.push({
        field: 'pipeline_id',
        op: 'eq',
        value: query.pipeline_id,
      });
    }
    if (query.stage_id) {
      combinedFilters.push({
        field: 'stage_id',
        op: 'eq',
        value: query.stage_id,
      });
    }
    if (query.owner_id) {
      combinedFilters.push({
        field: 'owner_id',
        op: 'eq',
        value: query.owner_id,
      });
    }
    if (query.company_id) {
      combinedFilters.push({
        field: 'company_id',
        op: 'eq',
        value: query.company_id,
      });
    }
    if (query.expected_close_from) {
      combinedFilters.push({
        field: 'expected_close_date',
        op: 'gte',
        value: query.expected_close_from,
      });
    }
    if (query.expected_close_to) {
      combinedFilters.push({
        field: 'expected_close_date',
        op: 'lte',
        value: query.expected_close_to,
      });
    }

    if (combinedFilters.length > MAX_DEAL_FILTERS) {
      throw new BadRequestException(
        `Cannot apply more than ${MAX_DEAL_FILTERS} filters in a single query`,
      );
    }

    return this.dealsService.list(req.user.id, workspaceId, {
      limit: query.limit,
      offset: query.offset,
      search: query.search,
      sortBy: query.sort_by,
      sortOrder: query.sort_order,
      filters: combinedFilters,
    });
  }

  @Post()
  @UseGuards(AuthGuard, WorkspaceMemberGuard)
  async create(
    @Param('workspaceId') workspaceId: string,
    @Req() req: WorkspaceRequest,
    @Body() body: unknown,
  ): Promise<DealResponse> {
    const input = parseOrThrow<CreateDealInput>(createDealSchema, body);
    return this.dealsService.create(req.user.id, workspaceId, input);
  }

  @Post('bulk-delete')
  @UseGuards(AuthGuard, WorkspaceMemberGuard)
  async bulkDelete(
    @Param('workspaceId') workspaceId: string,
    @Req() req: WorkspaceRequest,
    @Body() body: unknown,
  ): Promise<{ deleted: number }> {
    const input = parseOrThrow<BulkDeleteDealsInput>(bulkDeleteDealsSchema, body);
    return this.dealsService.bulkSoftDelete(req.user.id, workspaceId, input.ids);
  }

  @Get(':id')
  @UseGuards(AuthGuard, WorkspaceMemberGuard)
  async getById(
    @Param('workspaceId') workspaceId: string,
    @Param('id') id: string,
    @Req() req: WorkspaceRequest,
  ): Promise<DealResponse> {
    assertUuidParam(id, 'deal');
    return this.dealsService.getById(req.user.id, workspaceId, id);
  }

  @Patch(':id')
  @UseGuards(AuthGuard, WorkspaceMemberGuard)
  async update(
    @Param('workspaceId') workspaceId: string,
    @Param('id') id: string,
    @Req() req: WorkspaceRequest,
    @Body() body: unknown,
  ): Promise<DealResponse> {
    assertUuidParam(id, 'deal');
    const input = parseOrThrow<UpdateDealInput>(updateDealSchema, body);
    return this.dealsService.update(req.user.id, workspaceId, id, input);
  }

  @Post(':id/move')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthGuard, WorkspaceMemberGuard)
  async move(
    @Param('workspaceId') workspaceId: string,
    @Param('id') id: string,
    @Req() req: WorkspaceRequest,
    @Body() body: unknown,
  ): Promise<DealResponse> {
    assertUuidParam(id, 'deal');
    const input = parseOrThrow<MoveDealInput>(moveDealSchema, body);
    return this.dealsService.move(req.user.id, workspaceId, id, input);
  }

  @Delete(':id')
  @UseGuards(AuthGuard, WorkspaceMemberGuard)
  async softDelete(
    @Param('workspaceId') workspaceId: string,
    @Param('id') id: string,
    @Req() req: WorkspaceRequest,
    @Body() body: unknown,
  ): Promise<{ success: boolean }> {
    assertUuidParam(id, 'deal');
    const input = parseOrThrow<DeleteDealInput>(deleteDealSchema, body ?? {});
    return this.dealsService.softDelete(req.user.id, workspaceId, id, input);
  }

  @Get(':id/history')
  @UseGuards(AuthGuard, WorkspaceMemberGuard)
  async getHistory(
    @Param('workspaceId') workspaceId: string,
    @Param('id') id: string,
    @Req() req: WorkspaceRequest,
  ): Promise<DealStageHistoryResponse[]> {
    assertUuidParam(id, 'deal');
    return this.dealsService.getHistory(req.user.id, workspaceId, id);
  }

  @Post(':id/contacts')
  @UseGuards(AuthGuard, WorkspaceMemberGuard)
  async addContact(
    @Param('workspaceId') workspaceId: string,
    @Param('id') id: string,
    @Req() req: WorkspaceRequest,
    @Body() body: unknown,
  ): Promise<DealContactSummary> {
    assertUuidParam(id, 'deal');
    const input = parseOrThrow<AddDealPersonInput>(addDealPersonSchema, body);
    return this.dealsService.addContact(req.user.id, workspaceId, id, input);
  }

  @Patch(':id/contacts/:personId')
  @UseGuards(AuthGuard, WorkspaceMemberGuard)
  async updateContact(
    @Param('workspaceId') workspaceId: string,
    @Param('id') id: string,
    @Param('personId') personId: string,
    @Req() req: WorkspaceRequest,
    @Body() body: unknown,
  ): Promise<DealContactSummary> {
    assertUuidParam(id, 'deal');
    assertUuidParam(personId, 'person');
    const input = parseOrThrow<UpdateDealPersonInput>(
      updateDealPersonSchema,
      body,
    );
    return this.dealsService.updateContact(
      req.user.id,
      workspaceId,
      id,
      personId,
      input,
    );
  }

  @Delete(':id/contacts/:personId')
  @UseGuards(AuthGuard, WorkspaceMemberGuard)
  async removeContact(
    @Param('workspaceId') workspaceId: string,
    @Param('id') id: string,
    @Param('personId') personId: string,
    @Req() req: WorkspaceRequest,
  ): Promise<{ success: boolean }> {
    assertUuidParam(id, 'deal');
    assertUuidParam(personId, 'person');
    return this.dealsService.removeContact(
      req.user.id,
      workspaceId,
      id,
      personId,
    );
  }
}
