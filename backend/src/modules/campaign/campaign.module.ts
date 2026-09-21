import { Module } from '@nestjs/common';
import { CampaignController } from './campaign.controller';
import { CampaignService } from './campaign.service';
import { ImportController } from './import.controller';
import { ImportService } from './import.service';
import { MatchController } from './match.controller';
import { MatchService } from './match.service';
import { PartnerSettlementService } from './partner-settlement.service';
import { DiscrepancyController } from './discrepancy.controller';
import { DiscrepancyService } from './discrepancy.service';

@Module({
  controllers: [
    CampaignController,
    ImportController,
    MatchController,
    DiscrepancyController,
  ],
  providers: [
    CampaignService,
    ImportService,
    MatchService,
    PartnerSettlementService,
    DiscrepancyService,
  ],
  exports: [PartnerSettlementService],
})
export class CampaignModule {}
