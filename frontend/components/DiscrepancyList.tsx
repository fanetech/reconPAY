import type { DiscrepancyRow } from '@/lib/api';
import { discrepancyLabel, formatDate, formatFcfa } from '@/lib/format';

const TYPE_STYLE = 'rounded-full border px-2 py-0.5 text-xs font-medium ';

export function DiscrepancyList({ items }: { items: DiscrepancyRow[] }) {
  if (items.length === 0) {
    return (
      <p className="rounded-lg border border-neutral-800 p-6 text-center text-sm text-neutral-500">
        Aucun écart. Lancez une réconciliation pour en générer.
      </p>
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-neutral-800">
      <table className="w-full text-left text-sm">
        <thead className="bg-neutral-900/60 text-neutral-400">
          <tr>
            <th className="px-3 py-2">Type suggéré</th>
            <th className="px-3 py-2">Réf. transaction</th>
            <th className="px-3 py-2">Réf. règlement</th>
            <th className="px-3 py-2">Écart montant</th>
            <th className="px-3 py-2">Commentaire</th>
            <th className="px-3 py-2">Détecté le</th>
          </tr>
        </thead>
        <tbody>
          {items.map((d) => (
            <tr key={d.id} className="border-t border-neutral-800">
              <td className="px-3 py-2">
                <span
                  className={
                    TYPE_STYLE +
                    'border-amber-500/30 bg-amber-500/15 text-amber-400'
                  }
                >
                  {discrepancyLabel(d.suggestedType ?? d.type)}
                </span>
              </td>
              <td className="px-3 py-2 font-mono text-xs">
                {d.transaction?.externalRef ?? '—'}
              </td>
              <td className="px-3 py-2 font-mono text-xs">
                {d.settlement?.partnerRef ?? '—'}
              </td>
              <td className="px-3 py-2">{formatFcfa(d.amountGap)}</td>
              <td className="px-3 py-2 text-neutral-400">{d.comment ?? '—'}</td>
              <td className="px-3 py-2 text-neutral-500">
                {formatDate(d.createdAt)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
