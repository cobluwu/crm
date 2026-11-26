import {
  Controller,
  Get,
  Param,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../../auth/guards/auth.guard';
import {
  WorkspaceMemberGuard,
  WorkspaceRequest,
} from '../guards/workspace-member.guard';
import { ActivityService } from './activity.service';
import { assertUuidParam, parseOrThrow } from '../common/validation.helpers';
import { listActivityQuerySchema, ActivityTimelinePage } from '@crm/shared';

@Controller('workspaces/:workspaceId/activity')
@UseGuards(AuthGuard, WorkspaceMemberGuard)
export class ActivityController {
  constructor(private readonly activityService: ActivityService) {}

  @Get()
  async list(
    @Param('workspaceId') workspaceId: string,
    @Req() req: WorkspaceRequest,
    @Query() rawQuery: Record<string, unknown>,
  ): Promise<ActivityTimelinePage> {
    assertUuidParam(workspaceId, 'workspace');
    const query = parseOrThrow(listActivityQuerySchema, rawQuery ?? {});
    return this.activityService.list(req.user.id, workspaceId, query);
  }
}
