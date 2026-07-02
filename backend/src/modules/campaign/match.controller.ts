import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Res,
  UseGuards,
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
import { CampaignOwnershipGuard } from '../../common/guards/campaign-ownership.guard';

@UseGuards(CampaignOwnershipGuard)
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

  /** Export CSV des écarts (détails + explication). */
  @Audit('CAMPAIGN_EXPORT_DISCREPANCIES', 'Campaign')
  @Get('discrepancies-export.csv')
  async exportDiscrepancies(
    @Param('campaignId') campaignId: string,
    @Res() res: Response,
  ) {
    const csv = await this.service.exportDiscrepancies(campaignId);
    res.set({
      'Content-Type': 'text/csv',
      'Content-Disposition': 'attachment; filename="ecarts.csv"',
    });
    res.send(csv);
  }

  /** Export Excel des écarts (détails + explication). */
  @Audit('CAMPAIGN_EXPORT_DISCREPANCIES', 'Campaign')
  @Get('discrepancies-export.xlsx')
  async exportDiscrepanciesExcel(
    @Param('campaignId') campaignId: string,
    @Res() res: Response,
  ) {
    const buffer = await this.service.exportDiscrepanciesExcel(campaignId);
    res.set({
      'Content-Type':
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="ecarts.xlsx"',
    });
    res.send(buffer);
  }

  @Get('stats')
  stats(@Param('campaignId') campaignId: string) {
    return this.service.stats(campaignId);
  }

  // ---- Mode un à un + suggestions ----

  @Get('unmatched')
  unmatched(@Param('campaignId') campaignId: string) {
    return this.service.unmatched(campaignId);
  }

  // Suggestions d'appariement par similarité (références + montants).
  @Get('suggestions')
  suggestions(@Param('campaignId') campaignId: string) {
    return this.service.suggestions(campaignId);
  }

  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('CAMPAIGN_MATCH_MANUAL', 'MatchResult')
  @Post('manual')
  matchManual(
    @Param('campaignId') campaignId: string,
    @Body() body: { leftId: string; rightId: string },
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.matchManual(campaignId, body.leftId, body.rightId, user.userId);
  }

  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('CAMPAIGN_UNMATCH', 'MatchResult')
  @Post('unmatch')
  unmatch(
    @Param('campaignId') campaignId: string,
    @Body() body: { leftId: string; rightId: string },
  ) {
    return this.service.unmatch(campaignId, body.leftId, body.rightId);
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

  // Export de la liste validée (Excel).
  @Audit('CAMPAIGN_EXPORT', 'Campaign')
  @Get('export.xlsx')
  async exportXlsx(
    @Param('campaignId') campaignId: string,
    @Res() res: Response,
  ) {
    const buffer = await this.service.exportValidatedExcel(campaignId);
    res.set({
      'Content-Type':
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="liste-validee.xlsx"',
    });
    res.send(buffer);
  }
}
