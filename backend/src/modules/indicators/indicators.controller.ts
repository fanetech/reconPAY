import {
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { IndicatorsService } from './indicators.service';
import { IndicatorHistoryService } from './indicator-history.service';
import { CampaignOwnershipGuard } from '../../common/guards/campaign-ownership.guard';

@UseGuards(CampaignOwnershipGuard)
@Controller('campaigns/:campaignId/indicators')
export class IndicatorsController {
  constructor(
    private readonly service: IndicatorsService,
    private readonly history: IndicatorHistoryService,
  ) {}

  /** Indicateurs de pilotage de la campagne (cache Redis, TTL 60 s). */
  @Get()
  get(@Param('campaignId') campaignId: string) {
    return this.service.get(campaignId);
  }

  /**
   * Série temporelle d'une métrique, pour les courbes de tendance. `target`
   * désigne le canal (métriques ventilées) ; absent pour une métrique de
   * portée campagne.
   */
  @Get('history')
  async serie(
    @Param('campaignId') campaignId: string,
    @Query('metric') metric: string,
    @Query('target') target?: string,
    @Query('days') days?: string,
  ) {
    const targetId = target && target.length > 0 ? target : null;
    const window = days ? Number(days) : undefined;
    const [points, stats] = await Promise.all([
      this.history.serie(campaignId, metric, targetId, window),
      this.history.stats(campaignId, metric, targetId, window),
    ]);
    return { metric, target: targetId, points, stats };
  }

  /** Force un recalcul immédiat (contourne le cache). */
  @Post('refresh')
  refresh(@Param('campaignId') campaignId: string) {
    return this.service.refresh(campaignId);
  }
}
