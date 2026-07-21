import { Module } from '@nestjs/common';
import { IndicatorsModule } from '../indicators/indicators.module';
import { CampaignModule } from '../campaign/campaign.module';
import { AlertingService } from './alerting.service';
import { AlertEvaluatorService } from './alert-evaluator.service';
import {
  AlertingController,
  CampaignAlertingController,
} from './alerting.controller';

/**
 * Alertes par règles/seuils : évaluation planifiée des indicateurs, lecture,
 * qualification, escalade (RG-10/11). Seuils paramétrables via RuleConfig.
 */
@Module({
  imports: [IndicatorsModule, CampaignModule],
  controllers: [AlertingController, CampaignAlertingController],
  providers: [AlertingService, AlertEvaluatorService],
})
export class AlertingModule {}
