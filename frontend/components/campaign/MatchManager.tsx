'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Play, Loader2, Download, Info } from 'lucide-react';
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

export function MatchManager({
  campaignId,
  strategy = 'NORMALIZATION',
}: {
  campaignId: string;
  strategy?: string;
}) {
  const router = useRouter();
  const [stats, setStats] = useState<Stats | null>(null);
  const [discrepancies, setDiscrepancies] = useState<Discrepancy[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [lastRun, setLastRun] = useState<Run | null>(null);
  const [category, setCategory] = useState<string>(ALL);
  const [busy, setBusy] = useState(false);

  async function load() {
    const base = `/api/backend/campaigns/${campaignId}/match`;
    const [s, d, c, r] = await Promise.all([
      fetch(`${base}/stats`, { cache: 'no-store' }).then((x) => (x.ok ? x.json() : null)),
      fetch(`${base}/discrepancies`, { cache: 'no-store' }).then((x) => (x.ok ? x.json() : [])),
      fetch(`${base}/categories`, { cache: 'no-store' }).then((x) => (x.ok ? x.json() : [])),
      fetch(`${base}/runs`, { cache: 'no-store' }).then((x) => (x.ok ? x.json() : [])),
    ]);
    setStats(s);
    setDiscrepancies(d);
    setCategories(c);
    setLastRun(r?.[0] ?? null);
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignId]);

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
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  // Taux basé sur l'état réel des lignes (robuste aux re-runs), pas le dernier run.
  const denom = (stats?.matched ?? 0) + (stats?.discrepancy ?? 0);
  const rate = denom > 0 ? formatPercent((stats?.matched ?? 0) / denom) : '—';

  const isManual = strategy === 'MANUAL';

  return (
    <div className="space-y-6">
      {isManual && (
        <div className="flex items-start gap-3 rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
          <div>
            <p className="font-medium">Stratégie « Appariement manuel » active</p>
            <p className="text-muted-foreground">
              « Lancer le rapprochement » ne calcule aucun appariement
              automatique dans ce mode (par conception). Utilisez les
              suggestions par similarité ou l’appariement manuel ci-dessous
              pour traiter les lignes. Pour un rapprochement automatique par
              clé, passez la stratégie sur « Normalisation » dans l’onglet
              Règles.
            </p>
          </div>
        </div>
      )}
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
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
                    Catégorie : {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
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
            Écarts détectés ({discrepancies.length})
          </CardTitle>
          {discrepancies.length > 0 && (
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
                {discrepancies.slice(0, 200).map((d) => (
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
                {discrepancies.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                      Aucun écart. Lancez un rapprochement.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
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
