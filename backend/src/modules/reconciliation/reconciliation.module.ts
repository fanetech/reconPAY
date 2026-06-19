import { Module } from '@nestjs/common';
import { ReconciliationController } from './reconciliation.controller';
import { ReconciliationService } from './reconciliation.service';
import { MatchingEngine } from './matching.engine';
import { RuleConfigService } from './rule-config.service';

@Module({
  controllers: [ReconciliationController],
  providers: [ReconciliationService, MatchingEngine, RuleConfigService],
})
export class ReconciliationModule {}
