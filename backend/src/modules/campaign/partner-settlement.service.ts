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

/** Solde de versement ventilé par canal (toutes sources RIGHT confondues). */
export interface CategorySettlementBalance {
  category: string;
  due: string;
  received: string;
  outstanding: string;
}

const NO_CATEGORY_LABEL = 'Sans catégorie';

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
        category: dto.category,
        reference: dto.reference,
        comment: dto.comment,
        recordedBy: userId,
      },
    });
  }

  /** Canaux présents dans les lignes RIGHT d'une source (peuple le sélecteur de saisie). */
  async listSourceCategories(
    campaignId: string,
    sourceId: string,
  ): Promise<string[]> {
    await this.getRightSource(campaignId, sourceId);
    const rows = await this.prisma.$queryRaw<Array<{ category: string }>>(Prisma.sql`
      SELECT DISTINCT COALESCE(le."category", ${NO_CATEGORY_LABEL}) AS category
      FROM "LedgerEntry" le
      WHERE le."sourceId" = ${sourceId} AND le."side" = 'RIGHT'
      ORDER BY 1
    `);
    return rows.map((r) => r.category);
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

  /** Solde (dû/versé/reste) ventilé par canal, toutes sources RIGHT confondues. */
  async listByCategory(
    campaignId: string,
  ): Promise<CategorySettlementBalance[]> {
    const dueRows = await this.prisma.$queryRaw<
      Array<{ category: string; due: bigint }>
    >(Prisma.sql`
      SELECT COALESCE(le."category", ${NO_CATEGORY_LABEL}) AS category,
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

    const receivedGroups = await this.prisma.partnerSettlementReceipt.groupBy({
      by: ['category'],
      where: { campaignId },
      _sum: { amount: true },
    });

    const byCategory = new Map<
      string,
      { due: bigint; received: bigint }
    >();
    for (const row of dueRows) {
      byCategory.set(row.category, { due: row.due, received: 0n });
    }
    for (const g of receivedGroups) {
      const key = g.category ?? NO_CATEGORY_LABEL;
      const entry = byCategory.get(key) ?? { due: 0n, received: 0n };
      entry.received += g._sum.amount ?? 0n;
      byCategory.set(key, entry);
    }

    return Array.from(byCategory.entries())
      .map(([category, { due, received }]) => ({
        category,
        due: due.toString(),
        received: received.toString(),
        outstanding: (due - received).toString(),
      }))
      .sort((a, b) => (BigInt(b.due) > BigInt(a.due) ? 1 : -1));
  }
}
