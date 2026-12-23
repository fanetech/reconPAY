import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Response } from 'express';
import { DiscrepancyStatus, DiscrepancyType, Role } from '@prisma/client';
import { DiscrepancyService } from './discrepancy.service';
import {
  BatchActionDto,
  DiscardDto,
  EscalateDiscrepancyDto,
  ProposeAdjustmentDto,
  RejectAdjustmentDto,
} from './dto/discrepancy.dto';
import { Roles } from '../../common/decorators/roles.decorator';
import { Audit } from '../../common/decorators/audit.decorator';
import { CampaignOwnershipGuard } from '../../common/guards/campaign-ownership.guard';
import {
  AuthUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';

/**
 * Workflow des écarts. La matrice des permissions (§7) distingue deux rôles :
 * l'analyste et le superviseur traitent les écarts, mais **seul le
 * superviseur valide un ajustement financier** — et jamais le sien (RG-07).
 * L'administrateur, lui, n'intervient pas sur les écarts.
 */
@UseGuards(CampaignOwnershipGuard)
@Controller('campaigns/:campaignId/discrepancies')
export class DiscrepancyController {
  constructor(private readonly service: DiscrepancyService) {}

  @Get()
  list(
    @Param('campaignId') campaignId: string,
    @Query('status') status?: DiscrepancyStatus,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('ref') ref?: string,
    @Query('type') type?: DiscrepancyType,
    @Query('category') category?: string,
    @Query('paymentMethod') paymentMethod?: string,
    @Query('refunded') refunded?: string,
  ) {
    return this.service.list(
      campaignId,
      status,
      page ? Number(page) : undefined,
      pageSize ? Number(pageSize) : undefined,
      ref,
      type,
      category,
      paymentMethod,
      refunded === 'true',
    );
  }

  @Get('counts')
  counts(@Param('campaignId') campaignId: string) {
    return this.service.counts(campaignId);
  }

  /**
   * Export CSV/Excel scopé au filtre courant de l'écran de traitement
   * (statut, type, canal, référence) — distinct de l'export non filtré de
   * « Écarts détectés » : colonnes centrées sur le workflow (qui a pris en
   * charge, proposé, validé).
   */
  @Audit('DISCREPANCY_EXPORT_FILTERED', 'CampaignDiscrepancy')
  @Get('export.csv')
  async exportCsv(
    @Param('campaignId') campaignId: string,
    @Res() res: Response,
    @Query('status') status?: DiscrepancyStatus,
    @Query('ref') ref?: string,
    @Query('type') type?: DiscrepancyType,
    @Query('category') category?: string,
    @Query('paymentMethod') paymentMethod?: string,
    @Query('refunded') refunded?: string,
  ) {
    const csv = await this.service.exportFilteredCsv(campaignId, status, ref, type, category, paymentMethod, refunded === 'true');
    res.set({
      'Content-Type': 'text/csv',
      'Content-Disposition': 'attachment; filename="traitement-ecarts.csv"',
    });
    res.send(csv);
  }

  @Audit('DISCREPANCY_EXPORT_FILTERED', 'CampaignDiscrepancy')
  @Get('export.xlsx')
  async exportExcel(
    @Param('campaignId') campaignId: string,
    @Res() res: Response,
    @Query('status') status?: DiscrepancyStatus,
    @Query('ref') ref?: string,
    @Query('type') type?: DiscrepancyType,
    @Query('category') category?: string,
    @Query('paymentMethod') paymentMethod?: string,
    @Query('refunded') refunded?: string,
  ) {
    const buffer = await this.service.exportFilteredExcel(campaignId, status, ref, type, category, paymentMethod, refunded === 'true');
    res.set({
      'Content-Type':
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="traitement-ecarts.xlsx"',
    });
    res.send(buffer);
  }

  @Get('counts-by-type')
  countsByType(@Param('campaignId') campaignId: string) {
    return this.service.countsByType(campaignId);
  }

  /** Mini tableau de bord du traitement des écarts (charge, âge moyen, propositions en souffrance). */
  @Get('summary')
  summary(@Param('campaignId') campaignId: string) {
    return this.service.summary(campaignId);
  }

  /**
   * Suggestion d'ajustement FEES à partir des cas déjà résolus pour le même
   * partenaire — aide au remplissage, jamais appliquée automatiquement
   * (RG-10) : renvoie `null` si aucun précédent suffisamment proche.
   */
  @Get(':id/suggest-adjustment')
  suggestAdjustment(
    @Param('campaignId') campaignId: string,
    @Param('id') id: string,
  ) {
    return this.service.suggestFeeAdjustment(campaignId, id);
  }

  /**
   * Déclenchement manuel de l'escalade auto (RG-09), en plus du cron horaire
   * — même logique que `alerts/run` pour les seuils : démontrable sans
   * attendre, idempotent (un écart déjà escaladé ne l'est pas deux fois).
   */
  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('DISCREPANCY_ESCALATE_OVERDUE', 'CampaignDiscrepancy')
  @Post('escalate-overdue')
  async escalateOverdue(@Param('campaignId') campaignId: string) {
    const escalated = await this.service.escalateOverdue(campaignId);
    return { escalated };
  }

  /**
   * Action en lot : prise en charge, écart, ou proposition directe d'un
   * TIMING déjà motivé. Jamais de proposition/validation FEES en lot
   * (RG-06/07 restent ligne par ligne).
   */
  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('DISCREPANCY_BATCH_ACTION', 'CampaignDiscrepancy')
  @Post('batch')
  batchAction(
    @Param('campaignId') campaignId: string,
    @Body() dto: BatchActionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.batchAction(campaignId, dto, user);
  }

  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('DISCREPANCY_TAKE', 'CampaignDiscrepancy')
  @Post(':id/take')
  take(
    @Param('campaignId') campaignId: string,
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.take(campaignId, id, user.userId);
  }

  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('DISCREPANCY_PROPOSE_ADJUSTMENT', 'CampaignDiscrepancy')
  @Post(':id/propose')
  propose(
    @Param('campaignId') campaignId: string,
    @Param('id') id: string,
    @Body() dto: ProposeAdjustmentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.proposeAdjustment(campaignId, id, dto, user);
  }

  /** RG-06 : la validation d'un ajustement financier est réservée au superviseur. */
  @Roles(Role.SUPERVISOR)
  @Audit('DISCREPANCY_VALIDATE_ADJUSTMENT', 'CampaignDiscrepancy')
  @Post(':id/validate')
  validate(
    @Param('campaignId') campaignId: string,
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.validateAdjustment(campaignId, id, user.userId);
  }

  @Roles(Role.SUPERVISOR)
  @Audit('DISCREPANCY_REJECT_ADJUSTMENT', 'CampaignDiscrepancy')
  @Post(':id/reject')
  reject(
    @Param('campaignId') campaignId: string,
    @Param('id') id: string,
    @Body() dto: RejectAdjustmentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.rejectAdjustment(campaignId, id, dto, user.userId);
  }

  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('DISCREPANCY_DISCARD', 'CampaignDiscrepancy')
  @Post(':id/discard')
  discard(
    @Param('campaignId') campaignId: string,
    @Param('id') id: string,
    @Body() dto: DiscardDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.discard(campaignId, id, dto, user);
  }

  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('DISCREPANCY_ESCALATE', 'CampaignDiscrepancy')
  @Post(':id/escalate')
  escalate(
    @Param('campaignId') campaignId: string,
    @Param('id') id: string,
    @Body() dto: EscalateDiscrepancyDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.escalate(campaignId, id, dto, user);
  }

  @Roles(Role.SUPERVISOR)
  @Audit('DISCREPANCY_REOPEN_ESCALATED', 'CampaignDiscrepancy')
  @Post(':id/reopen')
  reopen(
    @Param('campaignId') campaignId: string,
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.reopenEscalated(campaignId, id, user.userId);
  }
}
