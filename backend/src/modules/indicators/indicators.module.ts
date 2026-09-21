import { Module } from '@nestjs/common';
import { IndicatorsService } from './indicators.service';
import { IndicatorsController } from './indicators.controller';
import { IndicatorHistoryService } from './indicator-history.service';

/**
 * Moteur d'indicateurs de pilotage : KPI par campagne calculés à intervalle
 * régulier, cache Redis, exposés en REST. Consommés par le tableau de bord et
 * le moteur d'alertes par seuils.
 */
@Module({
  controllers: [IndicatorsController],
  providers: [IndicatorsService, IndicatorHistoryService],
  exports: [IndicatorsService, IndicatorHistoryService],
})
export class IndicatorsModule {}
