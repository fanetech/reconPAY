/**
 * Suggestions d'appariement par similarité — moteur déterministe et explicable
 * (distance de Levenshtein sur les références + proximité des montants).
 * Remplace l'ancien matching flou délégué au service externe : le calcul est
 * local, reproductible, et chaque suggestion est accompagnée d'une explication.
 * Le système propose, l'humain confirme (RG-10).
 */

export interface SuggestEntry {
  id: string;
  ref: string;
  amount: number;
}

export interface SuggestedPair {
  left_id: string;
  right_id: string;
  score: number; // 0..1
  reason: string; // explication lisible (affichée dans l'UI)
}

/** Distance de Levenshtein classique (itérative, deux lignes). */
function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  let curr = new Array<number>(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[b.length];
}

/** Réf. canonique pour comparaison : majuscules, alphanumérique seul. */
function canonical(ref: string): string {
  return ref.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Similarité de références normalisée [0..1]. */
function refSimilarity(a: string, b: string): number {
  const ca = canonical(a);
  const cb = canonical(b);
  const max = Math.max(ca.length, cb.length);
  if (max === 0) return 0;
  return 1 - levenshtein(ca, cb) / max;
}

/** Similarité de montants [0..1] : 1 si identiques, dégressif jusqu'à la tolérance. */
function amountSimilarity(a: number, b: number, tolerancePct: number): number {
  if (a === b) return 1;
  const base = Math.max(Math.abs(a), Math.abs(b));
  if (base === 0) return 0;
  const gapPct = (Math.abs(a - b) / base) * 100;
  if (gapPct > tolerancePct) return 0;
  return 1 - gapPct / tolerancePct;
}

const MIN_SCORE = 0.6;
const REF_WEIGHT = 0.7;
const AMOUNT_WEIGHT = 0.3;

/**
 * Propose des paires (gauche, droite) parmi les entrées non appariées.
 * Score pondéré référence (70 %) / montant (30 %), affectation gloutonne
 * un-à-un par score décroissant, seuil minimal 0,6.
 */
export function suggestPairs(
  left: SuggestEntry[],
  right: SuggestEntry[],
  amountTolerancePct = 2,
): SuggestedPair[] {
  const candidates: SuggestedPair[] = [];

  for (const l of left) {
    for (const r of right) {
      const refSim = refSimilarity(l.ref, r.ref);
      if (refSim < 0.5) continue; // références trop éloignées : inutile de scorer
      const amtSim = amountSimilarity(l.amount, r.amount, amountTolerancePct);
      const score = REF_WEIGHT * refSim + AMOUNT_WEIGHT * amtSim;
      if (score < MIN_SCORE) continue;

      const refPart = `références proches (${Math.round(refSim * 100)} %)`;
      const amtPart =
        l.amount === r.amount
          ? 'montants identiques'
          : amtSim > 0
            ? 'montants voisins'
            : 'montants différents';
      candidates.push({
        left_id: l.id,
        right_id: r.id,
        score: Math.round(score * 100) / 100,
        reason: `${refPart}, ${amtPart}`,
      });
    }
  }

  // Affectation gloutonne un-à-un : meilleure paire d'abord (RG-05).
  candidates.sort((a, b) => b.score - a.score);
  const usedLeft = new Set<string>();
  const usedRight = new Set<string>();
  const pairs: SuggestedPair[] = [];
  for (const c of candidates) {
    if (usedLeft.has(c.left_id) || usedRight.has(c.right_id)) continue;
    usedLeft.add(c.left_id);
    usedRight.add(c.right_id);
    pairs.push(c);
  }
  return pairs;
}
