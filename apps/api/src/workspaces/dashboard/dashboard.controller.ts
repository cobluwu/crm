import { Controller, Get, Param, Query, Req, UseGuards } from '@nestjs/common';
import {
  DashboardSummaryResponse,
  dashboardSummaryQuerySchema,
} from '@crm/shared';
import { AuthGuard } from '../../auth/guards/auth.guard';
import {
  WorkspaceMemberGuard,
  WorkspaceRequest,
} from '../guards/workspace-member.guard';
import { assertUuidParam, parseOrThrow } from '../common/validation.helpers';
import { DashboardService } from './dashboard.service';

@Controller('workspaces/:workspaceId/dashboard')
@UseGuards(AuthGuard, WorkspaceMemberGuard)
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('summary')
  async getSummary(
    @Param('workspaceId') workspaceId: string,
    @Req() req: WorkspaceRequest,
    @Query() rawQuery: Record<string, unknown>,
  ): Promise<DashboardSummaryResponse> {
    assertUuidParam(workspaceId, 'workspace');
    const query = parseOrThrow(dashboardSummaryQuerySchema, rawQuery ?? {});
    return this.dashboardService.getSummary(req.user.id, workspaceId, query);
  }
}
