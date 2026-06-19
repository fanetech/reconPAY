import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma, ReconciliationStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { MatchingEngine } from './matching.engine';
import { TransactionQueryDto } from './dto/transaction-query.dto';

@Injectable()
export class ReconciliationService {
  private readonly logger = new Logger(ReconciliationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly engine: MatchingEngine,
  ) {}

  /** Lance une session de réconciliation et y consigne les statistiques. */
  async run(triggeredBy = 'system') {
    const session = await this.prisma.reconciliationSession.create({
      data: { triggeredBy },
    });

    const outcome = await this.engine.run(triggeredBy);

    return this.prisma.reconciliationSession.update({
      where: { id: session.id },
      data: {
        finishedAt: new Date(),
        totalProcessed: outcome.totalProcessed,
        matchedCount: outcome.matchedCount,
        discrepancyCount: outcome.discrepancyCount,
        autoMatchRate: outcome.autoMatchRate,
      },
    });
  }

  async getSession(id: string) {
    const session = await this.prisma.reconciliationSession.findUnique({
      where: { id },
    });
    if (!session) {
      throw new NotFoundException(`Session ${id} introuvable.`);
    }
    return session;
  }

  async listSessions(limit = 20) {
    return this.prisma.reconciliationSession.findMany({
      orderBy: { startedAt: 'desc' },
      take: limit,
    });
  }

  /** Tableau filtrable des transactions (canal, partenaire, marchand, période). */
  async listTransactions(query: TransactionQueryDto) {
    const where: Prisma.TransactionWhereInput = {};
    if (query.channelId) where.channelId = query.channelId;
    if (query.partnerId) where.partnerId = query.partnerId;
    if (query.merchantId) where.merchantId = query.merchantId;
    if (query.status) where.reconciliationStatus = query.status;
    if (query.from || query.to) {
      where.transactionDate = {};
      if (query.from) where.transactionDate.gte = new Date(query.from);
      if (query.to) where.transactionDate.lte = new Date(query.to);
    }

    const take = Math.min(query.limit ?? 50, 200);
    const skip = query.offset ?? 0;

    const [items, total] = await Promise.all([
      this.prisma.transaction.findMany({
        where,
        orderBy: { transactionDate: 'desc' },
        take,
        skip,
        include: {
          channel: { select: { code: true, name: true } },
          partner: { select: { code: true, name: true } },
          merchant: { select: { externalId: true, name: true } },
        },
      }),
      this.prisma.transaction.count({ where }),
    ]);

    return { total, items, limit: take, offset: skip };
  }

  /** Liste des écarts avec leur type suggéré (filtrable par statut/type). */
  async listDiscrepancies(limit = 100) {
    return this.prisma.discrepancy.findMany({
      orderBy: { createdAt: 'desc' },
      take: Math.min(limit, 500),
      include: {
        transaction: {
          select: { externalRef: true, amount: true, channelId: true },
        },
        settlement: {
          select: { partnerRef: true, amount: true, partnerId: true },
        },
      },
    });
  }

  /** Données de référence pour alimenter les filtres du front. */
  async getReferenceData() {
    const [channels, partners, merchants] = await Promise.all([
      this.prisma.channel.findMany({
        select: { id: true, code: true, name: true },
        orderBy: { name: 'asc' },
      }),
      this.prisma.partner.findMany({
        select: { id: true, code: true, name: true },
        orderBy: { name: 'asc' },
      }),
      this.prisma.merchant.findMany({
        select: { id: true, externalId: true, name: true },
        orderBy: { name: 'asc' },
      }),
    ]);
    return { channels, partners, merchants };
  }

  /** Statistiques de synthèse (consommées par les écrans). */
  async getStats() {
    const [pending, matched, discrepancy, openDiscrepancies] =
      await Promise.all([
        this.prisma.transaction.count({
          where: { reconciliationStatus: ReconciliationStatus.PENDING },
        }),
        this.prisma.transaction.count({
          where: { reconciliationStatus: ReconciliationStatus.MATCHED },
        }),
        this.prisma.transaction.count({
          where: { reconciliationStatus: ReconciliationStatus.DISCREPANCY },
        }),
        this.prisma.discrepancy.count(),
      ]);
    return { pending, matched, discrepancy, openDiscrepancies };
  }
}
