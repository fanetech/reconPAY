import { Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { AnomalyController } from './anomaly.controller';
import { AnomalyService } from './anomaly.service';
import { AiClientService } from './ai-client.service';
import { AnomalyScheduler } from './anomaly.scheduler';

@Module({
  imports: [HttpModule],
  controllers: [AnomalyController],
  providers: [AnomalyService, AiClientService, AnomalyScheduler],
})
export class AnomalyModule {}
