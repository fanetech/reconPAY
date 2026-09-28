'use client';

import { useEffect, useRef, useState } from 'react';
import { Loader2, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { DiscrepancyTypeBadge } from '@/components/status-badges';
import { PaginationBar } from '@/components/pagination-bar';
import { formatFcfa, formatDate } from '@/lib/format';

interface EntryRef {
  externalRef: string;
  amount: string;
  valueDate: string;
  category: string | null;
  counterparty: string | null;
}
interface Discrepancy {
  id: string;
  type: string;
  suggestedType: string | null;
  amountGap: string | null;
  comment: string | null;
  left: EntryRef | null;
  right: EntryRef | null;
}

/**
 * Liste paginée des écarts détectés par le dernier rapprochement, avec
 * export CSV/Excel (non paginé, couvre tous les écarts). Le bandeau de
 * lancement et les indicateurs (Taux de matching, Rapprochées…) vivent au
 * niveau du parent (`RunControlBar`), communs aux trois onglets du
 * rapprochement — ils ne sont pas répétés ici.
 */
export function MatchManager({
  campaignId,
  refreshKey,
}: {
  campaignId: string;
  /** Change de valeur pour forcer un rechargement (ex. après un nouveau run). */
  refreshKey?: number;
}) {
  const [discrepancies, setDiscrepancies] = useState<Discrepancy[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const PAGE_SIZE = 30;
  const [page, setPage] = useState(1);

  const base = `/api/backend/campaigns/${campaignId}/match`;

  async function load() {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(PAGE_SIZE),
      });
      const res = await fetch(`${base}/discrepancies?${params}`, { cache: 'no-store' });
      if (res.ok) {
        const d = await res.json();
        setDiscrepancies(d.items);
        setTotal(d.total);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignId, page]);

  // Un run (déclenché depuis RunControlBar) recalcule tous les écarts : on
  // se recharge quand refreshKey change, en ignorant le montage initial
  // (déjà couvert par l'effet ci-dessus, sinon double appel au premier rendu).
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    // La page précédente n'a plus de sens après un recalcul complet : on
    // revient au début (si déjà page 1, le changement de page ne
    // déclencherait pas l'effet ci-dessus, d'où le rechargement explicite).
    if (page === 1) void load();
    else setPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-base">Écarts détectés ({total})</CardTitle>
        {total > 0 && (
          <div className="flex gap-2">
            <Button variant="outline" size="sm" asChild>
              <a href={`/api/backend/campaigns/${campaignId}/match/discrepancies-export.csv`}>
                <Download className="h-4 w-4" /> CSV
              </a>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <a href={`/api/backend/campaigns/${campaignId}/match/discrepancies-export.xlsx`}>
                <Download className="h-4 w-4" /> Excel
              </a>
            </Button>
          </div>
        )}
      </CardHeader>
      <CardContent>
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Type</TableHead>
                <TableHead>Transaction (gauche)</TableHead>
                <TableHead>Contrepartie (droite)</TableHead>
                <TableHead className="text-right">Écart</TableHead>
                <TableHead>Explication</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {discrepancies.map((d) => (
                <TableRow key={d.id}>
                  <TableCell>
                    <DiscrepancyTypeBadge type={d.suggestedType ?? d.type} />
                  </TableCell>
                  <TableCell>
                    {d.left ? (
                      <div className="leading-tight">
                        <div className="font-mono text-xs">{d.left.externalRef}</div>
                        <div className="text-xs tabular-nums text-muted-foreground">
                          {formatFcfa(d.left.amount)} · {formatDate(d.left.valueDate)}
                        </div>
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell>
                    {d.right ? (
                      <div className="leading-tight">
                        <div className="font-mono text-xs">{d.right.externalRef}</div>
                        <div className="text-xs tabular-nums text-muted-foreground">
                          {formatFcfa(d.right.amount)} · {formatDate(d.right.valueDate)}
                        </div>
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatFcfa(d.amountGap)}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{d.comment ?? '—'}</TableCell>
                </TableRow>
              ))}
              {total === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                    Aucun écart. Lancez un rapprochement.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
          <PaginationBar
            page={page}
            pageSize={PAGE_SIZE}
            total={total}
            onChange={setPage}
            loading={loading}
          />
        </div>
      </CardContent>
    </Card>
  );
}
