import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { AnomalyService } from './anomaly.service';

/** Job planifié de détection d'anomalies (J4). */
@Injectable()
export class AnomalyScheduler {
  private readonly logger = new Logger(AnomalyScheduler.name);

  constructor(private readonly anomaly: AnomalyService) {}

  // Toutes les 30 min (ENF-03 : rafraîchissement fréquent). Ajustable.
  @Cron(CronExpression.EVERY_30_MINUTES)
  async scheduled(): Promise<void> {
    try {
      await this.anomaly.runDetection();
    } catch (e) {
      this.logger.error(
        `Échec de la détection planifiée: ${e instanceof Error ? e.message : e}`,
      );
    }
  }
}
