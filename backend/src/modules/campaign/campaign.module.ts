import { Module } from '@nestjs/common';
import { CampaignController } from './campaign.controller';
import { CampaignService } from './campaign.service';
import { ImportController } from './import.controller';
import { ImportService } from './import.service';
import { MatchController } from './match.controller';
import { MatchService } from './match.service';
import { PartnerSettlementService } from './partner-settlement.service';

@Module({
  controllers: [CampaignController, ImportController, MatchController],
  providers: [CampaignService, ImportService, MatchService, PartnerSettlementService],
  exports: [PartnerSettlementService],
})
export class CampaignModule {}
