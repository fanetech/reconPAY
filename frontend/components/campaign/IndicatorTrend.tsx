'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Loader2, TrendingUp } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface SeriePoint {
  capturedAt: string;
  value: number;
}

interface SerieStats {
  count: number;
  median: number;
  mad: number;
  min: number;
  max: number;
  last: number | null;
}

interface SerieResponse {
  metric: string;
  target: string | null;
  points: SeriePoint[];
  stats: SerieStats | null;
}

/** Métriques historisées, avec le libellé affiché et leur unité. */
const METRICS: Array<{ key: string; label: string; rate: boolean; byChannel: boolean }> = [
  { key: 'autoMatchRate', label: 'Taux de rapprochement automatique', rate: true, byChannel: false },
  { key: 'failureRateByPaymentMethod', label: "Taux d'échec par moyen de paiement", rate: true, byChannel: true },
  { key: 'openDiscrepancies', label: 'Écarts ouverts', rate: false, byChannel: false },
  { key: 'avgLatencyDays', label: 'Latence moyenne (jours)', rate: false, byChannel: false },
];

/** Sensibilité par défaut du calibrage adaptatif, pour figurer la bande. */
const DEFAULT_K = 3;

const NO_TARGET = '__none__';

function formatValue(value: number, rate: boolean): string {
  return rate ? `${Math.round(value * 1000) / 10} %` : String(Math.round(value * 100) / 100);
}

/**
 * Courbe de tendance d'un indicateur, avec la bande de normalité
 * (médiane ± k·MAD) calculée sur la série affichée.
 *
 * C'est la lecture visuelle du calibrage adaptatif : un point qui sort de la
 * bande est exactement ce qu'une règle en mode adaptatif signale. Le graphe
 * rend donc vérifiable, à l'œil, la décision du moteur.
 */
export function IndicatorTrend({
  campaignId,
  categories,
}: {
  campaignId: string;
  categories: string[];
}) {
  const [metric, setMetric] = useState(METRICS[0].key);
  const [target, setTarget] = useState<string>(NO_TARGET);
  const [days, setDays] = useState('30');
  const [data, setData] = useState<SerieResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const current = METRICS.find((m) => m.key === metric) ?? METRICS[0];

  // Une métrique ventilée par canal a besoin d'une cible ; on retombe sur le
  // premier canal disponible quand on bascule vers ce type de métrique.
  useEffect(() => {
    if (current.byChannel && target === NO_TARGET && categories.length > 0) {
      setTarget(categories[0]);
    }
    if (!current.byChannel && target !== NO_TARGET) {
      setTarget(NO_TARGET);
    }
  }, [current.byChannel, target, categories]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ metric, days });
      if (current.byChannel && target !== NO_TARGET) params.set('target', target);
      const res = await fetch(
        `/api/backend/campaigns/${campaignId}/indicators/history?${params}`,
        { cache: 'no-store' },
      );
      if (res.ok) setData(await res.json());
    } finally {
      setLoading(false);
    }
  }, [campaignId, metric, target, days, current.byChannel]);

  useEffect(() => {
    void load();
  }, [load]);

  // Bande de normalité : c'est le seuil qu'une règle adaptative appliquerait
  // sur cette même série.
  const band = useMemo(() => {
    if (!data?.stats || data.stats.count < 2) return null;
    const { median, mad } = data.stats;
    return { low: median - DEFAULT_K * mad, high: median + DEFAULT_K * mad, median };
  }, [data]);

  const chartData = (data?.points ?? []).map((p) => ({
    t: new Date(p.capturedAt).toLocaleString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }),
    value: p.value,
  }));

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
        <CardTitle className="flex items-center gap-2">
          <TrendingUp className="h-4 w-4" />
          Tendance
        </CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={metric} onValueChange={setMetric}>
            <SelectTrigger className="w-64">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {METRICS.map((m) => (
                <SelectItem key={m.key} value={m.key}>
                  {m.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {current.byChannel && categories.length > 0 && (
            <Select value={target} onValueChange={setTarget}>
              <SelectTrigger className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {categories.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <Select value={days} onValueChange={setDays}>
            <SelectTrigger className="w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="1">24 heures</SelectItem>
              <SelectItem value="7">7 jours</SelectItem>
              <SelectItem value="30">30 jours</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </CardHeader>

      <CardContent>
        {loading && (
          <div className="flex h-64 items-center justify-center text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        )}

        {!loading && chartData.length === 0 && (
          <div className="flex h-64 flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground">
            <p>Aucun relevé sur cette période.</p>
            <p className="max-w-md text-xs">
              L&apos;historique se constitue au fil des recalculs planifiés
              (toutes les 5 minutes). Les courbes apparaîtront une fois les
              premiers relevés enregistrés.
            </p>
          </div>
        )}

        {!loading && chartData.length > 0 && (
          <>
            <ResponsiveContainer width="100%" height={280}>
              <LineChart data={chartData} margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis
                  dataKey="t"
                  tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
                  minTickGap={32}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
                  tickFormatter={(v: number) => formatValue(v, current.rate)}
                  width={64}
                />
                <Tooltip
                  contentStyle={{
                    background: 'hsl(var(--card))',
                    border: '1px solid hsl(var(--border))',
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                  formatter={(v: number) => [formatValue(v, current.rate), current.label]}
                />
                {/* Bande de normalité : hors de cette zone, une règle adaptative alerte. */}
                {band && (
                  <ReferenceArea
                    y1={band.low}
                    y2={band.high}
                    fill="hsl(var(--muted-foreground))"
                    fillOpacity={0.12}
                  />
                )}
                {band && (
                  <ReferenceLine
                    y={band.median}
                    stroke="hsl(var(--muted-foreground))"
                    strokeDasharray="4 4"
                  />
                )}
                <Line
                  type="monotone"
                  dataKey="value"
                  stroke="hsl(var(--primary))"
                  strokeWidth={2}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>

            {data?.stats && (
              <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1 text-xs text-muted-foreground">
                <span>{data.stats.count} relevé(s)</span>
                <span>
                  Médiane{' '}
                  <span className="font-medium text-foreground tabular-nums">
                    {formatValue(data.stats.median, current.rate)}
                  </span>
                </span>
                <span>
                  Écart absolu médian{' '}
                  <span className="font-medium text-foreground tabular-nums">
                    {formatValue(data.stats.mad, current.rate)}
                  </span>
                </span>
                {band && (
                  <span>
                    Bande de normalité (± {DEFAULT_K} × MAD){' '}
                    <span className="font-medium text-foreground tabular-nums">
                      {formatValue(Math.max(0, band.low), current.rate)} –{' '}
                      {formatValue(band.high, current.rate)}
                    </span>
                  </span>
                )}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
