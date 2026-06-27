import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../../prisma/prisma.service';
import { AnomalyService } from './anomaly.service';

/** Job planifié de détection d'anomalies (J4), par campagne ayant des données. */
@Injectable()
export class AnomalyScheduler {
  private readonly logger = new Logger(AnomalyScheduler.name);

  constructor(
    private readonly anomaly: AnomalyService,
    private readonly prisma: PrismaService,
  ) {}

  // Toutes les 30 min (ENF-03 : rafraîchissement fréquent). Ajustable.
  @Cron(CronExpression.EVERY_30_MINUTES)
  async scheduled(): Promise<void> {
    try {
      // Campagnes ayant des données chargées (registre non vide).
      const campaigns = await this.prisma.campaign.findMany({
        where: { entries: { some: { status: { not: 'STAGED' } } } },
        select: { id: true },
      });
      for (const c of campaigns) {
        await this.anomaly.runDetection(c.id);
      }
    } catch (e) {
      this.logger.error(
        `Échec de la détection planifiée: ${e instanceof Error ? e.message : e}`,
      );
    }
  }
}
