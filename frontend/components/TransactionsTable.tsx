'use client';

import { useCallback, useEffect, useState } from 'react';
import type { ReferenceData, TransactionPage, TransactionRow } from '@/lib/api';
import { formatDate, formatFcfa } from '@/lib/format';
import { ReconBadge } from '@/components/status-badges';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

const PAGE_SIZE = 25;
const ALL = '__all__';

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
    Object.entries(filters).forEach(([k, v]) => {
      if (v) params[k] = v;
    });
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

  function set(key: keyof typeof filters, value: string) {
    setPage(0);
    setFilters((f) => ({ ...f, [key]: value === ALL ? '' : value }));
  }

  const items: TransactionRow[] = data?.items ?? [];
  const total = data?.total ?? 0;
  const maxPage = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={filters.channelId || ALL} onValueChange={(v) => set('channelId', v)}>
          <SelectTrigger className="w-44">
            <SelectValue placeholder="Canal" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Tous les canaux</SelectItem>
            {reference.channels.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={filters.partnerId || ALL} onValueChange={(v) => set('partnerId', v)}>
          <SelectTrigger className="w-44">
            <SelectValue placeholder="Partenaire" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Tous les partenaires</SelectItem>
            {reference.partners.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={filters.status || ALL} onValueChange={(v) => set('status', v)}>
          <SelectTrigger className="w-40">
            <SelectValue placeholder="Statut" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Tous les statuts</SelectItem>
            <SelectItem value="PENDING">En attente</SelectItem>
            <SelectItem value="MATCHED">Rapproché</SelectItem>
            <SelectItem value="DISCREPANCY">Écart</SelectItem>
          </SelectContent>
        </Select>

        <Input
          type="date"
          className="w-40"
          value={filters.from}
          onChange={(e) => set('from', e.target.value)}
        />
        <Input
          type="date"
          className="w-40"
          value={filters.to}
          onChange={(e) => set('to', e.target.value)}
        />
      </div>

      <div className="rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Référence</TableHead>
              <TableHead className="text-right">Montant</TableHead>
              <TableHead>Canal</TableHead>
              <TableHead>Partenaire</TableHead>
              <TableHead>Date</TableHead>
              <TableHead>Statut</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((t) => (
              <TableRow key={t.id}>
                <TableCell className="font-mono text-xs">{t.externalRef}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatFcfa(t.amount)}
                </TableCell>
                <TableCell>{t.channel?.name ?? '—'}</TableCell>
                <TableCell>{t.partner?.name ?? '—'}</TableCell>
                <TableCell className="text-muted-foreground">
                  {formatDate(t.transactionDate)}
                </TableCell>
                <TableCell>
                  <ReconBadge status={t.reconciliationStatus} />
                </TableCell>
              </TableRow>
            ))}
            {items.length === 0 && !loading && (
              <TableRow>
                <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                  Aucune transaction.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span className="tabular-nums">
          {total.toLocaleString('fr-FR')} transaction(s)
          {loading ? ' · chargement…' : ''}
        </span>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            disabled={page === 0}
          >
            Précédent
          </Button>
          <span className="tabular-nums">
            {page + 1} / {maxPage + 1}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPage((p) => Math.min(maxPage, p + 1))}
            disabled={page >= maxPage}
          >
            Suivant
          </Button>
        </div>
      </div>
    </div>
  );
}
