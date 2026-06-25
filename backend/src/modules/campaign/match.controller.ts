import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { MatchMode, Role } from '@prisma/client';
import { MatchService, RunScope } from './match.service';
import { Roles } from '../../common/decorators/roles.decorator';
import { Audit } from '../../common/decorators/audit.decorator';
import {
  AuthUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';

@Controller('campaigns/:campaignId/match')
export class MatchController {
  constructor(private readonly service: MatchService) {}

  // Lancer un rapprochement : global ou batch (par catégorie/période).
  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('CAMPAIGN_MATCH_RUN', 'MatchRun')
  @Post('run')
  run(
    @Param('campaignId') campaignId: string,
    @Body() body: { mode?: MatchMode; scope?: RunScope },
    @CurrentUser() user: AuthUser,
  ) {
    const mode = body.mode ?? MatchMode.GLOBAL;
    return this.service.run(campaignId, mode, body.scope ?? {}, user.userId);
  }

  @Get('runs')
  runs(@Param('campaignId') campaignId: string) {
    return this.service.listRuns(campaignId);
  }

  @Get('categories')
  categories(@Param('campaignId') campaignId: string) {
    return this.service.categories(campaignId);
  }

  @Get('discrepancies')
  discrepancies(@Param('campaignId') campaignId: string) {
    return this.service.listDiscrepancies(campaignId);
  }

  @Get('stats')
  stats(@Param('campaignId') campaignId: string) {
    return this.service.stats(campaignId);
  }
}
