import { Module } from '@nestjs/common';
import { AlertingService } from './alerting.service';
import {
  AlertingController,
  CampaignAlertingController,
} from './alerting.controller';

/** Alertes par règles/seuils : lecture, qualification, escalade (RG-10/11). */
@Module({
  controllers: [AlertingController, CampaignAlertingController],
  providers: [AlertingService],
})
export class AlertingModule {}
