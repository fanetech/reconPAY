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

  /** Déclenche manuellement une passe de détection (ANALYST/SUPERVISOR). */
  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('ANOMALY_RUN', 'Alert')
  @Post('run')
  run() {
    return this.service.runDetection();
  }

  /** Réentraîne le modèle à partir des qualifications (RG-12). */
  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('ANOMALY_RETRAIN', 'Alert')
  @Post('retrain')
  retrain() {
    return this.service.retrain();
  }

  @Get()
  list(@Query('status') status?: AlertStatus) {
    return this.service.list(status);
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.service.get(id);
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
}
