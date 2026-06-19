import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DiscrepancyStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

/**
 * Escalade automatique (RG-09) : tout écart non traité au-delà d'un délai
 * configurable (RuleConfig `discrepancy.autoEscalationHours`) passe ESCALATED.
 */
@Injectable()
export class EscalationScheduler {
  private readonly logger = new Logger(EscalationScheduler.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Cron(CronExpression.EVERY_HOUR)
  async escalateStale(): Promise<void> {
    const rule = await this.prisma.ruleConfig.findUnique({
      where: { key: 'discrepancy.autoEscalationHours' },
    });
    const hours = rule ? Number(rule.value) : 48;
    const threshold = new Date(Date.now() - hours * 60 * 60 * 1000);

    const stale = await this.prisma.discrepancy.findMany({
      where: {
        status: {
          in: [DiscrepancyStatus.OPEN, DiscrepancyStatus.IN_PROGRESS],
        },
        createdAt: { lt: threshold },
      },
      select: { id: true },
    });

    if (stale.length === 0) return;

    await this.prisma.discrepancy.updateMany({
      where: { id: { in: stale.map((s) => s.id) } },
      data: { status: DiscrepancyStatus.ESCALATED },
    });

    await this.audit.record({
      action: 'DISCREPANCY_AUTO_ESCALATE',
      entityType: 'Discrepancy',
      details: { count: stale.length, thresholdHours: hours },
    });

    this.logger.warn(
      `Escalade automatique de ${stale.length} écart(s) non traité(s) (> ${hours}h).`,
    );
  }
}
