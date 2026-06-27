import { Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import {
  AnomalyController,
  CampaignAnomalyController,
} from './anomaly.controller';
import { AnomalyService } from './anomaly.service';
import { AnomalyScheduler } from './anomaly.scheduler';

// AiClientService est fourni globalement par AiModule.
@Module({
  imports: [HttpModule],
  controllers: [AnomalyController, CampaignAnomalyController],
  providers: [AnomalyService, AnomalyScheduler],
})
export class AnomalyModule {}
