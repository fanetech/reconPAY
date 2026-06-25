import { Module } from '@nestjs/common';
import { CampaignController } from './campaign.controller';
import { CampaignService } from './campaign.service';
import { ImportController } from './import.controller';
import { ImportService } from './import.service';

@Module({
  controllers: [CampaignController, ImportController],
  providers: [CampaignService, ImportService],
})
export class CampaignModule {}
