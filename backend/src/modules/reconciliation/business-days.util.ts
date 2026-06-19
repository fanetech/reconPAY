/**
 * Calcule le nombre de jours ouvrés (lun-ven) entre deux dates, en valeur
 * absolue. Les week-ends ne comptent pas dans la fenêtre de rapprochement (RG-03).
 * Note : les jours fériés ne sont pas pris en compte en J2 (simplification ;
 * affinable via RuleConfig ultérieurement).
 */
export function businessDaysBetween(a: Date, b: Date): number {
  const start = new Date(
    Math.min(a.getTime(), b.getTime()),
  );
  const end = new Date(Math.max(a.getTime(), b.getTime()));

  // On compte par jour calendaire (UTC) pour éviter les effets de fuseau.
  const startDay = Date.UTC(
    start.getUTCFullYear(),
    start.getUTCMonth(),
    start.getUTCDate(),
  );
  const endDay = Date.UTC(
    end.getUTCFullYear(),
    end.getUTCMonth(),
    end.getUTCDate(),
  );

  let count = 0;
  const oneDay = 24 * 60 * 60 * 1000;
  for (let t = startDay; t < endDay; t += oneDay) {
    const dow = new Date(t + oneDay).getUTCDay(); // jour suivant
    if (dow !== 0 && dow !== 6) count++;
  }
  return count;
}
