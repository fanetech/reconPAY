import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AlertStatus, Role } from '@prisma/client';
import { AlertingService } from './alerting.service';
import { QualifyBatchDto } from './dto/qualify-batch.dto';
import { EscalateBatchDto } from './dto/escalate-batch.dto';
import { AlertEvaluatorService } from './alert-evaluator.service';
import { Roles } from '../../common/decorators/roles.decorator';
import { Audit } from '../../common/decorators/audit.decorator';
import {
  AuthUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { CampaignOwnershipGuard } from '../../common/guards/campaign-ownership.guard';

@Controller('alerts')
export class AlertingController {
  constructor(private readonly service: AlertingService) {}

  /** Liste des campagnes avec le nombre d'alertes ouvertes (page Alertes). */
  @Get('campaigns')
  campaigns(@CurrentUser() user: AuthUser) {
    return this.service.campaignsWithAlerts(user.organizationId, user.role);
  }

  /**
   * Bilan de qualification par règle (RG-12) : ce que les humains ont décidé
   * des alertes émises, pour guider l'ajustement des seuils. Réservé aux
   * profils habilités à paramétrer (SUPERVISOR pour le suivi, ADMIN qui agit).
   */
  @Roles(Role.SUPERVISOR, Role.ADMIN)
  @Get('qualification-report')
  qualificationReport(@CurrentUser() user: AuthUser) {
    return this.service.qualificationReport(user.organizationId);
  }

  /**
   * Lignes du registre à l'origine de l'alerte (détail). `ref` filtre sur la
   * référence ou la clé de rapprochement. Consultation : tous les rôles.
   */
  @Get(':id/entries')
  entries(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Query('ref') ref?: string,
  ) {
    return this.service.entries(id, user.organizationId, ref);
  }

  /** Qualification d'une alerte (CU-11) : ANALYST/SUPERVISOR (§7). */
  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('ALERT_QUALIFY', 'Alert')
  @Post(':id/qualify')
  qualify(
    @Param('id') id: string,
    @Body('status') status: AlertStatus,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.qualify(id, status, user);
  }

  /**
   * Qualification en lot (CU-11) : même statut appliqué à une sélection.
   * Limité aux qualifications — l'escalade et la clôture restent
   * individuelles, elles engagent une décision nominative.
   */
  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('ALERT_QUALIFY_BATCH', 'Alert')
  @Post('qualify-batch')
  qualifyBatch(@Body() dto: QualifyBatchDto, @CurrentUser() user: AuthUser) {
    return this.service.qualifyBatch(dto.ids, dto.status, user);
  }

  /**
   * Escalade en lot : une note d'investigation commune pour un groupe
   * d'alertes relevant du même incident. Chaque alerte garde son auteur
   * d'escalade, donc la séparation des tâches à la clôture s'applique.
   */
  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('ALERT_ESCALATE_BATCH', 'Alert')
  @Post('escalate-batch')
  escalateBatch(@Body() dto: EscalateBatchDto, @CurrentUser() user: AuthUser) {
    return this.service.escalateBatch(dto.ids, dto.note, user);
  }

  /** Escalade d'une alerte confirmée vers un superviseur (note de suivi). */
  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('ALERT_ESCALATE', 'Alert')
  @Post(':id/escalate')
  escalate(
    @Param('id') id: string,
    @Body('note') note: string | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.escalate(id, note, user);
  }

  /** Clôture d'une alerte escaladée (investigation terminée) : SUPERVISOR. */
  @Roles(Role.SUPERVISOR)
  @Audit('ALERT_RESOLVE', 'Alert')
  @Post(':id/resolve')
  resolve(
    @Param('id') id: string,
    @Body('note') note: string | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.resolveAlert(id, note, user);
  }
}

// Endpoints scopés par campagne.
@UseGuards(CampaignOwnershipGuard)
@Controller('campaigns/:campaignId/alerts')
export class CampaignAlertingController {
  constructor(
    private readonly service: AlertingService,
    private readonly evaluator: AlertEvaluatorService,
  ) {}

  /** Évalue les règles/seuils sur les indicateurs de la campagne. */
  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('ALERT_EVALUATE', 'Alert')
  @Post('run')
  run(@Param('campaignId') campaignId: string) {
    return this.evaluator.evaluate(campaignId);
  }

  @Get()
  list(
    @Param('campaignId') campaignId: string,
    @Query('status') status?: AlertStatus,
  ) {
    return this.service.list(campaignId, status);
  }
}
