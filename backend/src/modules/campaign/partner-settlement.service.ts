import { Injectable, NotFoundException } from '@nestjs/common';
import { LedgerSide, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateSettlementReceiptDto } from './dto/settlement-receipt.dto';

/** Solde de versement d'une source RIGHT (un partenaire de paiement). */
export interface PartnerSettlementBalance {
  sourceId: string;
  sourceLabel: string;
  due: string; // dû cumulé (MATCHED + DISCREPANCY/FEES), BigInt sérialisé
  received: string; // total versé, BigInt sérialisé
  outstanding: string; // reste à recevoir (due - received), BigInt sérialisé
  outstandingDays: number; // jours de retard (0 si reste <= 0)
  oldestUncoveredDate: string | null; // date de la ligne à l'origine du calcul de retard
}

/** Totaux de toute la campagne (tous partenaires/canaux confondus). */
export interface CampaignSettlementTotals {
  due: string;
  received: string;
  outstanding: string;
}

/**
 * Solde de versement par moyen de paiement. Un partenaire de paiement
 * (Orange Money, Moov, Wave…) règle pour son propre moyen de paiement : une
 * source RIGHT correspond donc à une ligne.
 */
export interface PaymentMethodSettlementBalance {
  sourceId: string;
  paymentMethod: string;
  due: string;
  received: string;
  outstanding: string;
}

/**
 * Suivi des versements réellement reçus par partenaire de paiement (une
 * DataSource côté RIGHT = un partenaire). Un partenaire règle souvent en
 * plusieurs tranches : chaque versement est saisi manuellement, le solde
 * (dû/versé/reste) est recalculé à la demande. RG-10 : simple constat,
 * aucune action corrective automatique.
 */
@Injectable()
export class PartnerSettlementService {
  constructor(private readonly prisma: PrismaService) {}

  /** Vérifie que la source appartient à la campagne et est bien côté RIGHT (le partenaire suivi). */
  private async getRightSource(campaignId: string, sourceId: string) {
    const source = await this.prisma.dataSource.findFirst({
      where: { id: sourceId, campaignId, side: LedgerSide.RIGHT },
    });
    if (!source) throw new NotFoundException('Source (partenaire) introuvable.');
    return source;
  }

  /** Saisie d'un versement reçu. */
  async recordReceipt(
    campaignId: string,
    sourceId: string,
    dto: CreateSettlementReceiptDto,
    userId: string,
  ) {
    await this.getRightSource(campaignId, sourceId);
    return this.prisma.partnerSettlementReceipt.create({
      data: {
        campaignId,
        sourceId,
        amount: BigInt(dto.amount),
        receivedAt: new Date(dto.receivedAt),
        reference: dto.reference,
        comment: dto.comment,
        recordedBy: userId,
      },
    });
  }

  /** Historique des versements d'une source, du plus récent au plus ancien. */
  async listReceipts(campaignId: string, sourceId: string) {
    await this.getRightSource(campaignId, sourceId);
    return this.prisma.partnerSettlementReceipt.findMany({
      where: { campaignId, sourceId },
      orderBy: { receivedAt: 'desc' },
    });
  }

  /** Solde (dû/versé/reste/retard) de toutes les sources RIGHT d'une campagne. */
  async listBalances(campaignId: string): Promise<PartnerSettlementBalance[]> {
    const sources = await this.prisma.dataSource.findMany({
      where: { campaignId, side: LedgerSide.RIGHT },
      orderBy: { createdAt: 'asc' },
    });
    return Promise.all(sources.map((s) => this.computeBalance(s.id, s.label)));
  }

  /** Solde d'une seule source (réutilisé par listBalances et par l'évaluateur d'alertes). */
  async computeBalance(
    sourceId: string,
    sourceLabel?: string,
  ): Promise<PartnerSettlementBalance> {
    const label =
      sourceLabel ??
      (
        await this.prisma.dataSource.findUnique({
          where: { id: sourceId },
          select: { label: true },
        })
      )?.label ??
      sourceId;

    // Dû cumulé : lignes RIGHT MATCHED (toujours), ou DISCREPANCY seulement
    // si l'écart lié est de type FEES (reconnu par le partenaire malgré
    // l'écart de montant). EXISTS évite tout produit cartésien si plusieurs
    // écarts référençaient la même ligne.
    const dueRows = await this.prisma.$queryRaw<Array<{ due: bigint }>>(Prisma.sql`
      SELECT COALESCE(SUM(le."amount"), 0)::bigint AS due
      FROM "LedgerEntry" le
      WHERE le."sourceId" = ${sourceId}
        AND le."side" = 'RIGHT'
        AND (
          le."status" = 'MATCHED'
          OR (
            le."status" = 'DISCREPANCY'
            AND EXISTS (
              SELECT 1 FROM "CampaignDiscrepancy" cd
              WHERE cd."rightEntryId" = le."id" AND cd."type" = 'FEES'
            )
          )
        )
    `);
    const due = dueRows[0]?.due ?? 0n;

    const receivedRow = await this.prisma.partnerSettlementReceipt.aggregate({
      where: { sourceId },
      _sum: { amount: true },
    });
    const received = receivedRow._sum.amount ?? 0n;

    const outstanding = due - received;

    // Retard : parmi les lignes éligibles triées par date, la première dont
    // le cumul (FIFO au niveau ligne, pas au franc près) dépasse le total
    // versé est "la plus ancienne ligne non couverte". Déterministe,
    // explicable, sans allocation versement↔ligne à persister.
    let outstandingDays = 0;
    let oldestUncoveredDate: string | null = null;
    if (outstanding > 0n) {
      const rows = await this.prisma.$queryRaw<Array<{ value_date: Date }>>(Prisma.sql`
        WITH eligible AS (
          SELECT le."valueDate",
                 SUM(le."amount") OVER (ORDER BY le."valueDate", le."id") AS running_total
          FROM "LedgerEntry" le
          WHERE le."sourceId" = ${sourceId}
            AND le."side" = 'RIGHT'
            AND (
              le."status" = 'MATCHED'
              OR (
                le."status" = 'DISCREPANCY'
                AND EXISTS (
                  SELECT 1 FROM "CampaignDiscrepancy" cd
                  WHERE cd."rightEntryId" = le."id" AND cd."type" = 'FEES'
                )
              )
            )
        )
        SELECT "valueDate" AS value_date FROM eligible
        WHERE running_total > ${received}
        ORDER BY "valueDate" ASC
        LIMIT 1
      `);
      if (rows[0]) {
        oldestUncoveredDate = rows[0].value_date.toISOString();
        const diffMs = Date.now() - rows[0].value_date.getTime();
        outstandingDays = Math.max(0, Math.floor(diffMs / 86_400_000));
      }
    }

    return {
      sourceId,
      sourceLabel: label,
      due: due.toString(),
      received: received.toString(),
      outstanding: outstanding.toString(),
      outstandingDays,
      oldestUncoveredDate,
    };
  }

  /** Totaux de toute la campagne (tous partenaires/canaux confondus). */
  async campaignTotals(campaignId: string): Promise<CampaignSettlementTotals> {
    const dueRows = await this.prisma.$queryRaw<Array<{ due: bigint }>>(Prisma.sql`
      SELECT COALESCE(SUM(le."amount"), 0)::bigint AS due
      FROM "LedgerEntry" le
      WHERE le."campaignId" = ${campaignId}
        AND le."side" = 'RIGHT'
        AND (
          le."status" = 'MATCHED'
          OR (
            le."status" = 'DISCREPANCY'
            AND EXISTS (
              SELECT 1 FROM "CampaignDiscrepancy" cd
              WHERE cd."rightEntryId" = le."id" AND cd."type" = 'FEES'
            )
          )
        )
    `);
    const due = dueRows[0]?.due ?? 0n;

    const receivedRow = await this.prisma.partnerSettlementReceipt.aggregate({
      where: { campaignId },
      _sum: { amount: true },
    });
    const received = receivedRow._sum.amount ?? 0n;

    return {
      due: due.toString(),
      received: received.toString(),
      outstanding: (due - received).toString(),
    };
  }

  /** Solde (dû/versé/reste) par moyen de paiement, c'est-à-dire par partenaire (source RIGHT). */
  async listByPaymentMethod(
    campaignId: string,
  ): Promise<PaymentMethodSettlementBalance[]> {
    const sources = await this.prisma.dataSource.findMany({
      where: { campaignId, side: LedgerSide.RIGHT },
      select: { id: true, label: true },
      orderBy: { createdAt: 'asc' },
    });

    const dueRows = await this.prisma.$queryRaw<
      Array<{ source_id: string; due: bigint }>
    >(Prisma.sql`
      SELECT le."sourceId" AS source_id,
             COALESCE(SUM(le."amount"), 0)::bigint AS due
      FROM "LedgerEntry" le
      WHERE le."campaignId" = ${campaignId}
        AND le."side" = 'RIGHT'
        AND (
          le."status" = 'MATCHED'
          OR (
            le."status" = 'DISCREPANCY'
            AND EXISTS (
              SELECT 1 FROM "CampaignDiscrepancy" cd
              WHERE cd."rightEntryId" = le."id" AND cd."type" = 'FEES'
            )
          )
        )
      GROUP BY 1
    `);
    const dueBySource = new Map(dueRows.map((r) => [r.source_id, r.due]));

    const receivedGroups = await this.prisma.partnerSettlementReceipt.groupBy({
      by: ['sourceId'],
      where: { campaignId },
      _sum: { amount: true },
    });
    const receivedBySource = new Map(
      receivedGroups.map((g) => [g.sourceId, g._sum.amount ?? 0n]),
    );

    return sources
      .map((src) => {
        const due = dueBySource.get(src.id) ?? 0n;
        const received = receivedBySource.get(src.id) ?? 0n;
        return {
          sourceId: src.id,
          paymentMethod: src.label,
          due,
          received,
        };
      })
      .sort((a, b) => (b.due > a.due ? 1 : b.due < a.due ? -1 : 0))
      .map((r) => ({
        sourceId: r.sourceId,
        paymentMethod: r.paymentMethod,
        due: r.due.toString(),
        received: r.received.toString(),
        outstanding: (r.due - r.received).toString(),
      }));
  }
}
