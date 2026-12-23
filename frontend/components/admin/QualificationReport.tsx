'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, RefreshCw, ScanSearch } from 'lucide-react';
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

interface ReportRow {
  metric: string;
  scope: string;
  targetId: string;
  label: string | null;
  total: number;
  open: number;
  confirmed: number;
  falsePositive: number;
  watching: number;
  escalated: number;
  resolved: number;
  judged: number;
  falsePositiveRate: number | null;
  lastThreshold: number | null;
  recommendation: string;
}

const METRIC_LABEL: Record<string, string> = {
  autoMatchRate: 'Taux de rapprochement auto',
  failureRateByPaymentMethod: "Taux d'échec par moyen de paiement",
  failureRateByCategory: "Taux d'échec par canal (ancienne règle)",
  openDiscrepancies: 'Écarts ouverts',
  avgLatencyDays: 'Latence moyenne',
  partnerOutstandingDays: 'Retard de versement partenaire',
  partnerOutstandingAmount: 'Montant non versé par un partenaire',
};

/** Colore le taux selon sa gravité, pour repérer d'un coup d'œil. */
function rateTone(rate: number | null): string {
  if (rate === null) return 'text-muted-foreground';
  if (rate >= 0.5) return 'text-destructive font-semibold';
  if (rate >= 0.25) return 'text-warning font-medium';
  return 'text-foreground';
}

/**
 * Bilan de qualification par règle : ce que les humains ont décidé des
 * alertes émises. Répond à RG-12 — la qualification guide l'ajustement des
 * seuils. Le système mesure et recommande ; l'administrateur décide et agit.
 */
export function QualificationReport() {
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/backend/alerts/qualification-report', {
        cache: 'no-store',
      });
      if (res.ok) setRows(await res.json());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <div>
          <CardTitle className="flex items-center gap-2">
            <ScanSearch className="h-4 w-4" />
            Bilan de qualification des alertes
          </CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">
            Ce que les analystes ont décidé des alertes émises, par règle. Un
            taux de faux positifs élevé indique un seuil trop sensible.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={loading}>
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="h-4 w-4" />
          )}
          Actualiser
        </Button>
      </CardHeader>

      <CardContent>
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Règle</TableHead>
                <TableHead>Périmètre</TableHead>
                <TableHead className="text-right">Émises</TableHead>
                <TableHead className="text-right">Confirmées</TableHead>
                <TableHead className="text-right">Faux positifs</TableHead>
                <TableHead className="text-right">Taux de FP</TableHead>
                <TableHead>Lecture</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={`${r.metric}:${r.scope}:${r.targetId}`}>
                  <TableCell className="font-medium">
                    {METRIC_LABEL[r.metric] ?? r.metric}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {r.label ?? (r.scope === 'CAMPAIGN' ? 'Campagne' : r.targetId)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{r.total}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {r.confirmed}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {r.falsePositive}
                  </TableCell>
                  <TableCell className={`text-right tabular-nums ${rateTone(r.falsePositiveRate)}`}>
                    {r.falsePositiveRate === null
                      ? '—'
                      : `${Math.round(r.falsePositiveRate * 100)} %`}
                  </TableCell>
                  <TableCell className="max-w-sm text-xs text-muted-foreground">
                    {r.recommendation}
                  </TableCell>
                </TableRow>
              ))}
              {!loading && rows.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={7}
                    className="py-8 text-center text-sm text-muted-foreground"
                  >
                    Aucune alerte qualifiée pour le moment. Le bilan se
                    constitue à mesure que les analystes tranchent les alertes.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>

        <p className="mt-3 text-xs text-muted-foreground">
          Le taux de faux positifs est calculé sur les seules alertes tranchées
          (confirmées ou classées faux positif) : une alerte encore ouverte
          n&apos;entre pas dans le calcul. Aucun seuil n&apos;est modifié
          automatiquement — la décision revient à l&apos;administrateur.
        </p>
      </CardContent>
    </Card>
  );
}
