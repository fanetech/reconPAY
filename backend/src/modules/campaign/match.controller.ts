import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Res,
} from '@nestjs/common';
import { Response } from 'express';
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

  // Validation (type VALIDATION_EXPORT).
  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('CAMPAIGN_VALIDATE', 'Campaign')
  @Post('validate')
  validate(
    @Param('campaignId') campaignId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.validate(campaignId, user.userId);
  }

  // Export de la liste validée (CSV).
  @Audit('CAMPAIGN_EXPORT', 'Campaign')
  @Get('export.csv')
  async exportCsv(
    @Param('campaignId') campaignId: string,
    @Res() res: Response,
  ) {
    const csv = await this.service.exportValidated(campaignId);
    res.set({
      'Content-Type': 'text/csv',
      'Content-Disposition': 'attachment; filename="liste-validee.csv"',
    });
    res.send(csv);
  }
}
