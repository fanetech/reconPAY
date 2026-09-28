'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Play, Loader2, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
import { DiscrepancyTypeBadge } from '@/components/status-badges';
import { PaginationBar } from '@/components/pagination-bar';
import { formatFcfa, formatPercent, formatDate } from '@/lib/format';

interface Stats {
  matched: number;
  discrepancy: number;
  loaded: number;
  openDiscrepancies: number;
}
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
interface Run {
  id: string;
  mode: string;
  matchedCount: number;
  discrepancyCount: number;
  autoMatchRate: number;
  finishedAt: string | null;
}

const ALL = '__all__';

export function MatchManager({ campaignId }: { campaignId: string }) {
  const router = useRouter();
  const [stats, setStats] = useState<Stats | null>(null);
  const [discrepancies, setDiscrepancies] = useState<Discrepancy[]>([]);
  const [discrepanciesTotal, setDiscrepanciesTotal] = useState(0);
  const [discrepanciesLoading, setDiscrepanciesLoading] = useState(false);
  const DISCREPANCIES_PAGE_SIZE = 50;
  const [discrepanciesPage, setDiscrepanciesPage] = useState(1);
  const [categories, setCategories] = useState<string[]>([]);
  const [lastRun, setLastRun] = useState<Run | null>(null);
  const [category, setCategory] = useState<string>(ALL);
  const [busy, setBusy] = useState(false);

  const base = `/api/backend/campaigns/${campaignId}/match`;

  async function load() {
    const [s, c, r] = await Promise.all([
      fetch(`${base}/stats`, { cache: 'no-store' }).then((x) => (x.ok ? x.json() : null)),
      fetch(`${base}/categories`, { cache: 'no-store' }).then((x) => (x.ok ? x.json() : [])),
      fetch(`${base}/runs`, { cache: 'no-store' }).then((x) => (x.ok ? x.json() : [])),
    ]);
    setStats(s);
    setCategories(c);
    setLastRun(r?.[0] ?? null);
  }

  // Les écarts sont chargés à part, page par page : la jointure gauche/droite
  // qu'ils portent est coûteuse à charger en un seul bloc (des centaines de
  // lignes) là où stats/categories/runs restent légers.
  async function loadDiscrepancies() {
    setDiscrepanciesLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(discrepanciesPage),
        pageSize: String(DISCREPANCIES_PAGE_SIZE),
      });
      const res = await fetch(`${base}/discrepancies?${params}`, { cache: 'no-store' });
      if (res.ok) {
        const d = await res.json();
        setDiscrepancies(d.items);
        setDiscrepanciesTotal(d.total);
      }
    } finally {
      setDiscrepanciesLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignId]);

  useEffect(() => {
    void loadDiscrepancies();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignId, discrepanciesPage]);

  async function run() {
    setBusy(true);
    try {
      const body =
        category === ALL
          ? { mode: 'GLOBAL' }
          : { mode: 'BATCH', scope: { category } };
      await fetch(`/api/backend/campaigns/${campaignId}/match/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      await load();
      // Le run recalcule tous les écarts : la page précédente n'a plus de
      // sens, on revient au début (le changement de page déclenche déjà le
      // rechargement via l'effet ci-dessus).
      if (discrepanciesPage === 1) await loadDiscrepancies();
      else setDiscrepanciesPage(1);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  // Taux basé sur l'état réel des lignes (robuste aux re-runs), pas le dernier run.
  const denom = (stats?.matched ?? 0) + (stats?.discrepancy ?? 0);
  const rate = denom > 0 ? formatPercent((stats?.matched ?? 0) / denom) : '—';

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-3">
              <span className="text-sm text-muted-foreground">Mode :</span>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger className="w-56">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>Global (tout le registre)</SelectItem>
                  {categories.map((c) => (
                    <SelectItem key={c} value={c}>
                      Canal : {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <p className="text-xs text-muted-foreground">
              Chaque lancement recalcule toute la campagne et n’apparie que les
              lignes du mode choisi.
            </p>
          </div>
          <Button onClick={run} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            Lancer le rapprochement
          </Button>
        </CardContent>
      </Card>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Taux de matching" value={rate} />
        <Stat label="Rapprochées" value={stats?.matched ?? '—'} />
        <Stat label="À traiter (LOADED)" value={stats?.loaded ?? '—'} />
        <Stat label="Écarts" value={stats?.openDiscrepancies ?? '—'} />
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">
            Écarts détectés ({discrepanciesTotal})
          </CardTitle>
          {discrepanciesTotal > 0 && (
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
                {discrepanciesTotal === 0 && (
                  <TableRow>
                    <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                      Aucun écart. Lancez un rapprochement.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
            <PaginationBar
              page={discrepanciesPage}
              pageSize={DISCREPANCIES_PAGE_SIZE}
              total={discrepanciesTotal}
              onChange={setDiscrepanciesPage}
              loading={discrepanciesLoading}
            />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <Card>
      <CardContent className="p-5">
        <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
        <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
      </CardContent>
    </Card>
  );
}
