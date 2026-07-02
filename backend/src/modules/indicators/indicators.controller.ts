import { Controller, Get, Param, Post,
  UseGuards,
} from '@nestjs/common';
import { IndicatorsService } from './indicators.service';
import { CampaignOwnershipGuard } from '../../common/guards/campaign-ownership.guard';

@UseGuards(CampaignOwnershipGuard)
@Controller('campaigns/:campaignId/indicators')
export class IndicatorsController {
  constructor(private readonly service: IndicatorsService) {}

  /** Indicateurs de pilotage de la campagne (cache Redis, TTL 60 s). */
  @Get()
  get(@Param('campaignId') campaignId: string) {
    return this.service.get(campaignId);
  }

  /** Force un recalcul immédiat (contourne le cache). */
  @Post('refresh')
  refresh(@Param('campaignId') campaignId: string) {
    return this.service.refresh(campaignId);
  }
}
