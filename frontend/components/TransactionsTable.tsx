'use client';

import { useCallback, useEffect, useState } from 'react';
import type {
  ReferenceData,
  TransactionPage,
  TransactionRow,
} from '@/lib/api';
import { formatDate, formatFcfa } from '@/lib/format';
import { ReconStatusBadge } from './ReconStatusBadge';

const PAGE_SIZE = 25;

export function TransactionsTable({ reference }: { reference: ReferenceData }) {
  const [filters, setFilters] = useState({
    channelId: '',
    partnerId: '',
    status: '',
    from: '',
    to: '',
  });
  const [page, setPage] = useState(0);
  const [data, setData] = useState<TransactionPage | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const params: Record<string, string> = {
      limit: String(PAGE_SIZE),
      offset: String(page * PAGE_SIZE),
    };
    if (filters.channelId) params.channelId = filters.channelId;
    if (filters.partnerId) params.partnerId = filters.partnerId;
    if (filters.status) params.status = filters.status;
    if (filters.from) params.from = filters.from;
    if (filters.to) params.to = filters.to;

    const qs = new URLSearchParams(params).toString();
    const res = await fetch(`/api/reconciliation/transactions?${qs}`, {
      cache: 'no-store',
    });
    setData(res.ok ? await res.json() : null);
    setLoading(false);
  }, [filters, page]);

  useEffect(() => {
    void load();
  }, [load]);

  function updateFilter(key: keyof typeof filters, value: string) {
    setPage(0);
    setFilters((f) => ({ ...f, [key]: value }));
  }

  const items: TransactionRow[] = data?.items ?? [];
  const total = data?.total ?? 0;
  const maxPage = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);

  const selectClass =
    'rounded-md border border-neutral-700 bg-neutral-900 px-2 py-1 text-sm';

  return (
    <div className="space-y-3">
      {/* Filtres */}
      <div className="flex flex-wrap gap-2">
        <select
          className={selectClass}
          value={filters.channelId}
          onChange={(e) => updateFilter('channelId', e.target.value)}
        >
          <option value="">Tous les canaux</option>
          {reference.channels.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          className={selectClass}
          value={filters.partnerId}
          onChange={(e) => updateFilter('partnerId', e.target.value)}
        >
          <option value="">Tous les partenaires</option>
          {reference.partners.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>

        <select
          className={selectClass}
          value={filters.status}
          onChange={(e) => updateFilter('status', e.target.value)}
        >
          <option value="">Tous les statuts</option>
          <option value="PENDING">En attente</option>
          <option value="MATCHED">Rapproché</option>
          <option value="DISCREPANCY">Écart</option>
        </select>

        <input
          type="date"
          className={selectClass}
          value={filters.from}
          onChange={(e) => updateFilter('from', e.target.value)}
        />
        <input
          type="date"
          className={selectClass}
          value={filters.to}
          onChange={(e) => updateFilter('to', e.target.value)}
        />
      </div>

      {/* Tableau */}
      <div className="overflow-x-auto rounded-lg border border-neutral-800">
        <table className="w-full text-left text-sm">
          <thead className="bg-neutral-900/60 text-neutral-400">
            <tr>
              <th className="px-3 py-2">Référence</th>
              <th className="px-3 py-2">Montant</th>
              <th className="px-3 py-2">Canal</th>
              <th className="px-3 py-2">Partenaire</th>
              <th className="px-3 py-2">Date</th>
              <th className="px-3 py-2">Statut</th>
            </tr>
          </thead>
          <tbody>
            {items.map((t) => (
              <tr key={t.id} className="border-t border-neutral-800">
                <td className="px-3 py-2 font-mono text-xs">{t.externalRef}</td>
                <td className="px-3 py-2">{formatFcfa(t.amount)}</td>
                <td className="px-3 py-2">{t.channel?.name ?? '—'}</td>
                <td className="px-3 py-2">{t.partner?.name ?? '—'}</td>
                <td className="px-3 py-2 text-neutral-400">
                  {formatDate(t.transactionDate)}
                </td>
                <td className="px-3 py-2">
                  <ReconStatusBadge status={t.reconciliationStatus} />
                </td>
              </tr>
            ))}
            {items.length === 0 && !loading && (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-neutral-500">
                  Aucune transaction.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="flex items-center justify-between text-sm text-neutral-400">
        <span>
          {total} transaction(s){loading ? ' — chargement…' : ''}
        </span>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            disabled={page === 0}
            className="rounded border border-neutral-700 px-2 py-1 disabled:opacity-40"
          >
            Précédent
          </button>
          <span>
            Page {page + 1} / {maxPage + 1}
          </span>
          <button
            onClick={() => setPage((p) => Math.min(maxPage, p + 1))}
            disabled={page >= maxPage}
            className="rounded border border-neutral-700 px-2 py-1 disabled:opacity-40"
          >
            Suivant
          </button>
        </div>
      </div>
    </div>
  );
}
