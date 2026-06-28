import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { AlertStatus, Role } from '@prisma/client';
import { AnomalyService } from './anomaly.service';
import { Roles } from '../../common/decorators/roles.decorator';
import { Audit } from '../../common/decorators/audit.decorator';
import {
  AuthUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';

@Controller('anomalies')
export class AnomalyController {
  constructor(private readonly service: AnomalyService) {}

  /** Liste des campagnes avec le nombre d'alertes ouvertes (page Alertes). */
  @Get('campaigns')
  campaigns() {
    return this.service.campaignsWithAlerts();
  }

  /** Qualification d'une alerte (CU-11, RG-12) : ANALYST/SUPERVISOR (§7). */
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
@Controller('campaigns/:campaignId/anomalies')
export class CampaignAnomalyController {
  constructor(private readonly service: AnomalyService) {}

  /** Déclenche la détection sur le registre de la campagne. */
  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('ANOMALY_RUN', 'Alert')
  @Post('run')
  run(@Param('campaignId') campaignId: string) {
    return this.service.runDetection(campaignId);
  }

  /** Réentraîne le modèle à partir des qualifications de la campagne (RG-12). */
  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('ANOMALY_RETRAIN', 'Alert')
  @Post('retrain')
  retrain(@Param('campaignId') campaignId: string) {
    return this.service.retrain(campaignId);
  }

  @Get()
  list(
    @Param('campaignId') campaignId: string,
    @Query('status') status?: AlertStatus,
  ) {
    return this.service.list(campaignId, status);
  }
}
