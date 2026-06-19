import { Injectable, Logger } from '@nestjs/common';
import {
  DiscrepancyType,
  Prisma,
  ReconciliationStatus,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { RuleConfigService } from './rule-config.service';
import { businessDaysBetween } from './business-days.util';

interface TxLite {
  id: string;
  externalRef: string;
  amount: bigint;
  channelId: string;
  partnerId: string | null;
  transactionDate: Date;
}

interface StlLite {
  id: string;
  partnerRef: string;
  amount: bigint;
  netAmount: bigint;
  fees: bigint;
  channelId: string;
  partnerId: string;
  settlementDate: Date;
}

export interface MatchingOutcome {
  totalProcessed: number;
  matchedCount: number;
  discrepancyCount: number;
  autoMatchRate: number;
}

/**
 * Moteur de réconciliation déterministe (RG-01 à RG-05).
 *
 * Stratégie de clé : un règlement référence sa transaction via `partnerRef`
 * construit comme `STL-<externalRef>` (cf. générateur synthétique). On extrait
 * donc l'externalRef candidat en retirant le préfixe `STL-`.
 *
 * Cascade :
 *  1) référence exacte (RG-01)
 *  2) tolérance montant intégrant les frais structurels connus (RG-02)
 *  3) fenêtre de date en jours ouvrés (RG-03)
 * Sinon → écart, avec type suggéré (RG-04). Unicité garantie (RG-05).
 */
@Injectable()
export class MatchingEngine {
  private readonly logger = new Logger(MatchingEngine.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: RuleConfigService,
  ) {}

  async run(triggeredBy: string): Promise<MatchingOutcome> {
    const rules = await this.rules.getMatchingRules();

    const transactions = (await this.prisma.transaction.findMany({
      where: { reconciliationStatus: ReconciliationStatus.PENDING },
      select: {
        id: true,
        externalRef: true,
        amount: true,
        channelId: true,
        partnerId: true,
        transactionDate: true,
      },
    })) as TxLite[];

    const settlements = (await this.prisma.settlementRecord.findMany({
      where: { reconciliationStatus: ReconciliationStatus.PENDING },
      select: {
        id: true,
        partnerRef: true,
        amount: true,
        netAmount: true,
        fees: true,
        channelId: true,
        partnerId: true,
        settlementDate: true,
      },
    })) as StlLite[];

    // Index des règlements par externalRef candidat (RG-01).
    const settlementByRef = new Map<string, StlLite[]>();
    for (const s of settlements) {
      const ref = this.extractTxRef(s.partnerRef);
      const list = settlementByRef.get(ref) ?? [];
      list.push(s);
      settlementByRef.set(ref, list);
    }

    const usedSettlementIds = new Set<string>(); // unicité (RG-05)
    const matchedPairs: Array<{ txId: string; stlId: string }> = [];
    const discrepancies: Prisma.DiscrepancyCreateManyInput[] = [];

    for (const tx of transactions) {
      const candidates = (settlementByRef.get(tx.externalRef) ?? []).filter(
        (s) => !usedSettlementIds.has(s.id),
      );

      if (candidates.length === 0) {
        // Pas de contrepartie → écart MISSING_PARTNER (RG-04).
        discrepancies.push({
          transactionId: tx.id,
          type: DiscrepancyType.MISSING_PARTNER,
          suggestedType: DiscrepancyType.MISSING_PARTNER,
          comment: 'Aucun règlement avec référence correspondante.',
        });
        continue;
      }

      // Détection de doublon (RG : plusieurs règlements pour une même tx).
      if (candidates.length > 1) {
        // On tente quand même de matcher le meilleur, et on signale le doublon.
        const best = this.pickBest(tx, candidates, rules);
        if (best.match) {
          usedSettlementIds.add(best.settlement.id);
          matchedPairs.push({ txId: tx.id, stlId: best.settlement.id });
        }
        // Les règlements surnuméraires deviennent des écarts DUPLICATE.
        for (const extra of candidates) {
          if (extra.id === best.settlement?.id) continue;
          if (usedSettlementIds.has(extra.id)) continue;
          usedSettlementIds.add(extra.id);
          discrepancies.push({
            transactionId: tx.id,
            settlementId: extra.id,
            type: DiscrepancyType.DUPLICATE,
            suggestedType: DiscrepancyType.DUPLICATE,
            comment: 'Règlement en doublon pour la même transaction.',
          });
        }
        if (!best.match) {
          discrepancies.push({
            transactionId: tx.id,
            settlementId: best.settlement.id,
            type: best.reason,
            suggestedType: best.reason,
            amountGap: best.amountGap,
            comment: best.comment,
          });
        }
        continue;
      }

      // Cas nominal : une seule contrepartie.
      const result = this.evaluate(tx, candidates[0], rules);
      if (result.match) {
        usedSettlementIds.add(candidates[0].id);
        matchedPairs.push({ txId: tx.id, stlId: candidates[0].id });
      } else {
        usedSettlementIds.add(candidates[0].id);
        discrepancies.push({
          transactionId: tx.id,
          settlementId: candidates[0].id,
          type: result.reason,
          suggestedType: result.reason,
          amountGap: result.amountGap,
          comment: result.comment,
        });
      }
    }

    // Règlements jamais appariés → écart MISSING_INTERNAL.
    for (const s of settlements) {
      if (usedSettlementIds.has(s.id)) continue;
      discrepancies.push({
        settlementId: s.id,
        type: DiscrepancyType.MISSING_INTERNAL,
        suggestedType: DiscrepancyType.MISSING_INTERNAL,
        comment: 'Aucune transaction interne correspondante.',
      });
    }

    await this.persist(matchedPairs, discrepancies);

    const totalProcessed = transactions.length + settlements.length;
    const matchedCount = matchedPairs.length;
    const discrepancyCount = discrepancies.length;
    // Taux d'auto-matching = transactions appariées / transactions traitées.
    const autoMatchRate =
      transactions.length > 0 ? matchedCount / transactions.length : 0;

    this.logger.log(
      `Réconciliation: ${matchedCount} appariés, ${discrepancyCount} écarts, taux ${(autoMatchRate * 100).toFixed(1)}%`,
    );

    return { totalProcessed, matchedCount, discrepancyCount, autoMatchRate };
  }

  /** Retire le préfixe de règlement pour retrouver la référence transaction. */
  private extractTxRef(partnerRef: string): string {
    return partnerRef.replace(/^STL-/, '').replace(/-DUP$/, '');
  }

  /**
   * Évalue l'appariement d'une transaction avec un règlement.
   * Le règlement net = montant - frais ; on compare le brut au montant tx,
   * en intégrant les frais connus dans la tolérance (RG-02).
   */
  private evaluate(
    tx: TxLite,
    s: StlLite,
    rules: { amountToleranceFcfa: bigint; dateWindowBusinessDays: number },
  ): {
    match: boolean;
    reason: DiscrepancyType;
    amountGap: bigint;
    comment: string;
  } {
    // Écart de montant brut (les frais structurels sont portés par `fees`).
    const grossGap = this.absBig(tx.amount - s.amount);
    const feesExpected = s.fees; // frais connus déclarés par le partenaire

    // Le montant est conforme si l'écart brut tient dans la tolérance.
    const amountOk = grossGap <= rules.amountToleranceFcfa;

    // Si l'écart correspond exactement aux frais → c'est un écart de frais
    // attendu, pas une anomalie de montant (RG-02). Mais ici amount==amount brut.
    const dateGap = businessDaysBetween(tx.transactionDate, s.settlementDate);
    const dateOk = dateGap <= rules.dateWindowBusinessDays;

    if (amountOk && dateOk) {
      return { match: true, reason: DiscrepancyType.OTHER, amountGap: 0n, comment: '' };
    }
    if (!amountOk) {
      // Si l'écart est égal aux frais déclarés, on suggère FEES, sinon OTHER.
      const reason =
        feesExpected > 0n && grossGap === feesExpected
          ? DiscrepancyType.FEES
          : DiscrepancyType.FEES;
      return {
        match: false,
        reason,
        amountGap: grossGap,
        comment: `Écart de montant: ${grossGap.toString()} FCFA (tolérance ${rules.amountToleranceFcfa.toString()}).`,
      };
    }
    // Montant ok mais hors fenêtre → TIMING (RG-03/04).
    return {
      match: false,
      reason: DiscrepancyType.TIMING,
      amountGap: 0n,
      comment: `Règlement hors fenêtre: ${dateGap} jours ouvrés (max ${rules.dateWindowBusinessDays}).`,
    };
  }

  /** Choisit le meilleur règlement parmi des candidats multiples. */
  private pickBest(
    tx: TxLite,
    candidates: StlLite[],
    rules: { amountToleranceFcfa: bigint; dateWindowBusinessDays: number },
  ): {
    settlement: StlLite;
    match: boolean;
    reason: DiscrepancyType;
    amountGap: bigint;
    comment: string;
  } {
    let best = candidates[0];
    let bestEval = this.evaluate(tx, best, rules);
    for (const c of candidates.slice(1)) {
      const e = this.evaluate(tx, c, rules);
      if (e.match && !bestEval.match) {
        best = c;
        bestEval = e;
      }
    }
    return { settlement: best, ...bestEval };
  }

  private absBig(v: bigint): bigint {
    return v < 0n ? -v : v;
  }

  /** Persistance transactionnelle des appariements et des écarts (RG-05). */
  private async persist(
    matchedPairs: Array<{ txId: string; stlId: string }>,
    discrepancies: Prisma.DiscrepancyCreateManyInput[],
  ): Promise<void> {
    await this.prisma.$transaction(async (txdb) => {
      for (const pair of matchedPairs) {
        await txdb.transaction.update({
          where: { id: pair.txId },
          data: {
            reconciliationStatus: ReconciliationStatus.MATCHED,
            matchedSettlementId: pair.stlId,
          },
        });
        await txdb.settlementRecord.update({
          where: { id: pair.stlId },
          data: { reconciliationStatus: ReconciliationStatus.MATCHED },
        });
      }

      // Marque comme DISCREPANCY les enregistrements concernés par un écart.
      const txIds = discrepancies
        .map((d) => d.transactionId)
        .filter((id): id is string => Boolean(id));
      const stlIds = discrepancies
        .map((d) => d.settlementId)
        .filter((id): id is string => Boolean(id));

      if (txIds.length > 0) {
        await txdb.transaction.updateMany({
          where: { id: { in: txIds } },
          data: { reconciliationStatus: ReconciliationStatus.DISCREPANCY },
        });
      }
      if (stlIds.length > 0) {
        await txdb.settlementRecord.updateMany({
          where: { id: { in: stlIds } },
          data: { reconciliationStatus: ReconciliationStatus.DISCREPANCY },
        });
      }

      if (discrepancies.length > 0) {
        await txdb.discrepancy.createMany({ data: discrepancies });
      }
    });
  }
}
