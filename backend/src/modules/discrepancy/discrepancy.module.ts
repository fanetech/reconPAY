import { Module } from '@nestjs/common';
import { DiscrepancyController } from './discrepancy.controller';
import { DiscrepancyService } from './discrepancy.service';
import { EscalationScheduler } from './escalation.scheduler';

@Module({
  controllers: [DiscrepancyController],
  providers: [DiscrepancyService, EscalationScheduler],
})
export class DiscrepancyModule {}
