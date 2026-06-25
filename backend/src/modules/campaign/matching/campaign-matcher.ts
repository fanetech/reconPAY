import {
  DiscrepancyType,
  LedgerSide,
  LedgerStatus,
  MatchMethod,
  Prisma,
} from '@prisma/client';
import { businessDaysBetween } from './business-days.util';
import { MatchingRules } from '../rules/default-rules';

export interface EntryLite {
  id: string;
  externalRef: string;
  matchingKey: string;
  amount: bigint;
  valueDate: Date;
  category: string | null;
  label: string | null; // statut métier (ex. CAPTURED) — utilisé en validation externe
}

export interface MatchOutcome {
  matches: Array<{
    leftId: string | null;
    rightId: string | null;
    method: MatchMethod;
    score: number;
  }>;
  discrepancies: Array<{
    leftEntryId: string | null;
    rightEntryId: string | null;
    type: DiscrepancyType;
    amountGap: bigint | null;
    comment: string;
  }>;
  matchedLeftIds: string[];
  matchedRightIds: string[];
}

function absBig(v: bigint): bigint {
  return v < 0n ? -v : v;
}

/** Tolérance de montant effective (FCFA) selon les règles. */
function amountWithinTolerance(
  left: bigint,
  right: bigint,
  rules: MatchingRules,
): boolean {
  const gap = absBig(left - right);
  const t = rules.amountTolerance;
  if (t.mode === 'EXACT') return gap === 0n;
  if (t.mode === 'FIXED') return gap <= BigInt(Math.round(t.value));
  // PERCENT
  const allowed = (left * BigInt(Math.round(t.value * 100))) / 10000n;
  return gap <= allowed;
}

/**
 * Moteur de rapprochement générique : apparie les entrées LEFT et RIGHT d'une
 * campagne selon ses règles (clé normalisée → tolérance montant → fenêtre date).
 * Indépendant du domaine : fonctionne pour tous les types de campagne.
 */
export function runMatching(
  left: EntryLite[],
  right: EntryLite[],
  rules: MatchingRules,
): MatchOutcome {
  const matches: MatchOutcome['matches'] = [];
  const discrepancies: MatchOutcome['discrepancies'] = [];
  const usedRight = new Set<string>();
  const matchedLeftIds: string[] = [];
  const matchedRightIds: string[] = [];

  // Index RIGHT par clé de rapprochement.
  const rightByKey = new Map<string, EntryLite[]>();
  for (const r of right) {
    const list = rightByKey.get(r.matchingKey) ?? [];
    list.push(r);
    rightByKey.set(r.matchingKey, list);
  }

  for (const l of left) {
    const candidates = (rightByKey.get(l.matchingKey) ?? []).filter(
      (r) => !usedRight.has(r.id),
    );

    if (candidates.length === 0) {
      discrepancies.push({
        leftEntryId: l.id,
        rightEntryId: null,
        type: DiscrepancyType.MISSING_PARTNER,
        amountGap: null,
        comment: 'Aucune contrepartie (clé sans correspondance à droite).',
      });
      continue;
    }

    // Doublons : plusieurs candidats pour une même clé.
    if (candidates.length > 1 && rules.detectDuplicates) {
      const best = candidates[0];
      usedRight.add(best.id);
      matchedLeftIds.push(l.id);
      matchedRightIds.push(best.id);
      matches.push({ leftId: l.id, rightId: best.id, method: MatchMethod.EXACT, score: 1 });
      for (const extra of candidates.slice(1)) {
        usedRight.add(extra.id);
        discrepancies.push({
          leftEntryId: l.id,
          rightEntryId: extra.id,
          type: DiscrepancyType.DUPLICATE,
          amountGap: null,
          comment: 'Contrepartie en doublon pour la même clé.',
        });
      }
      continue;
    }

    const r = candidates[0];
    const amountOk = amountWithinTolerance(l.amount, r.amount, rules);
    const dateGap = businessDaysBetween(l.valueDate, r.valueDate);
    const dateOk = rules.dateWindow.businessDays
      ? dateGap <= rules.dateWindow.days
      : Math.abs(
          Math.round(
            (r.valueDate.getTime() - l.valueDate.getTime()) / 86400000,
          ),
        ) <= rules.dateWindow.days;

    if (amountOk && dateOk) {
      usedRight.add(r.id);
      matchedLeftIds.push(l.id);
      matchedRightIds.push(r.id);
      matches.push({ leftId: l.id, rightId: r.id, method: MatchMethod.EXACT, score: 1 });
    } else if (!amountOk) {
      usedRight.add(r.id);
      discrepancies.push({
        leftEntryId: l.id,
        rightEntryId: r.id,
        type: DiscrepancyType.FEES,
        amountGap: absBig(l.amount - r.amount),
        comment: `Écart de montant: ${absBig(l.amount - r.amount).toString()} FCFA.`,
      });
    } else {
      usedRight.add(r.id);
      discrepancies.push({
        leftEntryId: l.id,
        rightEntryId: r.id,
        type: DiscrepancyType.TIMING,
        amountGap: null,
        comment: `Hors fenêtre: ${dateGap} jours (max ${rules.dateWindow.days}).`,
      });
    }
  }

  // RIGHT jamais appariés → manquant côté interne.
  for (const r of right) {
    if (usedRight.has(r.id)) continue;
    discrepancies.push({
      leftEntryId: null,
      rightEntryId: r.id,
      type: DiscrepancyType.MISSING_INTERNAL,
      amountGap: null,
      comment: 'Contrepartie sans correspondance à gauche.',
    });
  }

  return { matches, discrepancies, matchedLeftIds, matchedRightIds };
}

/**
 * Validation externe (type EXTERNAL_VALIDATION) : on apparie LEFT (interne) et
 * RIGHT (système externe) par clé, puis on compare le statut. Un statut
 * divergent → écart OTHER avec suggestion de correction (statut attendu).
 */
export function runExternalValidation(
  left: EntryLite[],
  right: EntryLite[],
  rules: MatchingRules,
): MatchOutcome {
  const matches: MatchOutcome['matches'] = [];
  const discrepancies: MatchOutcome['discrepancies'] = [];
  const usedRight = new Set<string>();
  const matchedLeftIds: string[] = [];
  const matchedRightIds: string[] = [];
  const mapping = rules.statusMapping ?? {};

  const rightByKey = new Map<string, EntryLite[]>();
  for (const r of right) {
    const list = rightByKey.get(r.matchingKey) ?? [];
    list.push(r);
    rightByKey.set(r.matchingKey, list);
  }

  for (const l of left) {
    const candidates = (rightByKey.get(l.matchingKey) ?? []).filter(
      (r) => !usedRight.has(r.id),
    );
    if (candidates.length === 0) {
      discrepancies.push({
        leftEntryId: l.id,
        rightEntryId: null,
        type: DiscrepancyType.MISSING_PARTNER,
        amountGap: null,
        comment: 'Transaction absente du système externe.',
      });
      continue;
    }
    const r = candidates[0];
    usedRight.add(r.id);
    const expected = mapping[(l.label ?? '').toUpperCase()];
    const externalStatus = (r.label ?? '').toUpperCase();
    if (expected && externalStatus && expected !== externalStatus) {
      discrepancies.push({
        leftEntryId: l.id,
        rightEntryId: r.id,
        type: DiscrepancyType.OTHER,
        amountGap: null,
        comment: `Statut divergent: interne "${l.label}" attend "${expected}", externe "${r.label}".`,
      });
    } else {
      matchedLeftIds.push(l.id);
      matchedRightIds.push(r.id);
      matches.push({ leftId: l.id, rightId: r.id, method: MatchMethod.EXACT, score: 1 });
    }
  }
  for (const r of right) {
    if (usedRight.has(r.id)) continue;
    discrepancies.push({
      leftEntryId: null,
      rightEntryId: r.id,
      type: DiscrepancyType.MISSING_INTERNAL,
      amountGap: null,
      comment: 'Présent dans le système externe, absent en interne.',
    });
  }
  return { matches, discrepancies, matchedLeftIds, matchedRightIds };
}

/** Statut LedgerEntry après matching (helper pour la persistance). */
export const matchedStatus = LedgerStatus.MATCHED;
export const discrepancyStatus = LedgerStatus.DISCREPANCY;
export { LedgerSide, Prisma };
