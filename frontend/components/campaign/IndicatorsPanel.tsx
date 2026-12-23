'use client';

import { toast } from '@/lib/toast';
import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Loader2 } from 'lucide-react';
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
import { IndicatorTrend } from '@/components/campaign/IndicatorTrend';
import { formatFcfa, formatPercent } from '@/lib/format';

interface CategoryIndicator {
  category: string;
  count: number;
  countLeft: number;
  countRight: number;
  countGap: number;
  amount: string;
  amountLeft: string;
  amountRight: string;
  amountGap: string;
  failureRate: number;
}

/** Même structure que CategoryIndicator, ventilée par moyen de paiement (Orange, Moov…). */
interface PaymentMethodIndicator {
  paymentMethod: string;
  count: number;
  countLeft: number;
  countRight: number;
  countGap: number;
  amount: string;
  amountLeft: string;
  amountRight: string;
  amountGap: string;
  failureRate: number;
}

interface Indicators {
  generatedAt: string;
  autoMatchRate: number;
  counts: { matched: number; discrepancy: number; unmatched: number; loaded: number };
  amounts?: { left: string; right: string; gap: string };
  volumeByCategory: CategoryIndicator[];
  volumeByPaymentMethod: PaymentMethodIndicator[];
  avgLatencyDays: number | null;
  openDiscrepancies: number;
  avgResolutionHours: number | null;
}

/** Indicateurs de pilotage de la campagne (KPI, rafraîchis toutes les 60 s). */
export function IndicatorsPanel({ campaignId }: { campaignId: string }) {
  const [data, setData] = useState<Indicators | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/backend/campaigns/${campaignId}/indicators`, {
      cache: 'no-store',
    });
    if (res.ok) setData(await res.json());
  }, [campaignId]);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 60_000);
    return () => clearInterval(t);
  }, [load]);

  async function refresh() {
    setBusy(true);
    try {
      const res = await fetch(
        `/api/backend/campaigns/${campaignId}/indicators/refresh`,
        { method: 'POST' },
      );
      if (res.ok) {
        setData(await res.json());
        toast.success('Indicateurs recalculés.');
      } else {
        toast.error('Échec du recalcul des indicateurs.');
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Indicateurs calculés sur le registre de la campagne (cache 60 s).
          {data && (
            <span className="ml-1 text-xs">
              Générés à {new Date(data.generatedAt).toLocaleTimeString('fr-FR')}.
            </span>
          )}
        </p>
        <Button variant="outline" size="sm" onClick={refresh} disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          Recalculer
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi
          label="Taux de rapprochement auto"
          value={data ? formatPercent(data.autoMatchRate) : '—'}
        />
        <Kpi label="Écarts ouverts" value={data?.openDiscrepancies ?? '—'} />
        <Kpi
          label="Latence moyenne"
          value={
            data?.avgLatencyDays !== null && data?.avgLatencyDays !== undefined
              ? `${data.avgLatencyDays} j`
              : '—'
          }
        />
        <Kpi
          label="Délai moyen de traitement"
          value={
            data?.avgResolutionHours !== null && data?.avgResolutionHours !== undefined
              ? `${data.avgResolutionHours} h`
              : '—'
          }
        />
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi label="Rapprochées" value={data?.counts.matched ?? '—'} />
        <Kpi label="En écart" value={data?.counts.discrepancy ?? '—'} />
        <Kpi label="Non appariées" value={data?.counts.unmatched ?? '—'} />
        <Kpi label="À traiter (LOADED)" value={data?.counts.loaded ?? '—'} />
      </div>

      {/* Tendance : rend visible la bande de normalité sur laquelle se
          calibrent les seuils adaptatifs. */}
      <IndicatorTrend
        campaignId={campaignId}
        categories={(data?.volumeByPaymentMethod ?? [])
          .map((p) => p.paymentMethod)
          .filter((m) => m !== 'Sans moyen de paiement')}
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Kpi
          label="Montant transactions (gauche)"
          value={data?.amounts ? formatFcfa(data.amounts.left) : '—'}
        />
        <Kpi
          label="Montant paiements (droite)"
          value={data?.amounts ? formatFcfa(data.amounts.right) : '—'}
        />
        <Kpi
          label="Montant des écarts"
          value={data?.amounts ? formatFcfa(data.amounts.gap) : '—'}
          accent={Boolean(data?.amounts && data.amounts.gap !== '0')}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Volumes et taux d’échec par canal</CardTitle>
          <p className="text-xs text-muted-foreground">
            Périmètre : lignes traitées par le rapprochement (les lignes « à
            traiter » ne sont pas comptées ici).
          </p>
        </CardHeader>
        <CardContent>
          <div className="rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Canal</TableHead>
                  <TableHead className="text-right">Vol. gauche</TableHead>
                  <TableHead className="text-right">Vol. droite</TableHead>
                  <TableHead className="text-right">Vol. écarts</TableHead>
                  <TableHead className="text-right">Montant gauche</TableHead>
                  <TableHead className="text-right">Montant droite</TableHead>
                  <TableHead className="text-right">Montant écarts</TableHead>
                  <TableHead className="text-right">Taux d’échec</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(data?.volumeByCategory ?? []).map((c) => (
                  <TableRow key={c.category}>
                    <TableCell>{c.category}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {c.countLeft ?? 0}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {c.countRight ?? 0}
                    </TableCell>
                    <TableCell
                      className={`text-right tabular-nums ${
                        c.countGap ? 'text-warning' : ''
                      }`}
                    >
                      {c.countGap ?? 0}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatFcfa(c.amountLeft ?? '0')}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatFcfa(c.amountRight ?? '0')}
                    </TableCell>
                    <TableCell
                      className={`text-right tabular-nums ${
                        c.amountGap && c.amountGap !== '0' ? 'text-warning' : ''
                      }`}
                    >
                      {formatFcfa(c.amountGap ?? '0')}
                    </TableCell>
                    <TableCell
                      className={`text-right tabular-nums ${
                        c.failureRate >= 0.2 ? 'text-destructive' : ''
                      }`}
                    >
                      {formatPercent(c.failureRate)}
                    </TableCell>
                  </TableRow>
                ))}
                {(!data || data.volumeByCategory.length === 0) && (
                  <TableRow>
                    <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">
                      Aucune donnée. Chargez des fichiers puis lancez un rapprochement.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Volumes et taux d’échec par moyen de paiement</CardTitle>
          <p className="text-xs text-muted-foreground">
            Moyen de paiement (Orange, Moov…) — distinct du canal (mobile, web,
            TPE…) ci-dessus. Même périmètre : lignes traitées uniquement.
          </p>
        </CardHeader>
        <CardContent>
          <div className="rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Moyen de paiement</TableHead>
                  <TableHead className="text-right">Vol. gauche</TableHead>
                  <TableHead className="text-right">Vol. droite</TableHead>
                  <TableHead className="text-right">Vol. écarts</TableHead>
                  <TableHead className="text-right">Montant gauche</TableHead>
                  <TableHead className="text-right">Montant droite</TableHead>
                  <TableHead className="text-right">Montant écarts</TableHead>
                  <TableHead className="text-right">Taux d’échec</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(data?.volumeByPaymentMethod ?? []).map((p) => (
                  <TableRow key={p.paymentMethod}>
                    <TableCell>{p.paymentMethod}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {p.countLeft ?? 0}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {p.countRight ?? 0}
                    </TableCell>
                    <TableCell
                      className={`text-right tabular-nums ${
                        p.countGap ? 'text-warning' : ''
                      }`}
                    >
                      {p.countGap ?? 0}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatFcfa(p.amountLeft ?? '0')}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatFcfa(p.amountRight ?? '0')}
                    </TableCell>
                    <TableCell
                      className={`text-right tabular-nums ${
                        p.amountGap && p.amountGap !== '0' ? 'text-warning' : ''
                      }`}
                    >
                      {formatFcfa(p.amountGap ?? '0')}
                    </TableCell>
                    <TableCell
                      className={`text-right tabular-nums ${
                        p.failureRate >= 0.2 ? 'text-destructive' : ''
                      }`}
                    >
                      {formatPercent(p.failureRate)}
                    </TableCell>
                  </TableRow>
                ))}
                {(!data || data.volumeByPaymentMethod.length === 0) && (
                  <TableRow>
                    <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">
                      Aucune donnée de moyen de paiement. Mappez la
                      colonne « Moyen de paiement » à l’import si votre
                      fichier source la fournit.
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

function Kpi({
  label,
  value,
  accent = false,
}: {
  label: string;
  value: string | number;
  accent?: boolean;
}) {
  return (
    <Card>
      <CardContent className="p-5">
        <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
        <div
          className={`mt-1 text-2xl font-semibold tabular-nums ${
            accent ? 'text-warning' : ''
          }`}
        >
          {value}
        </div>
      </CardContent>
    </Card>
  );
}
