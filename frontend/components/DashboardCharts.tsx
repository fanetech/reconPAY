'use client';

import { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { FolderKanban, CheckCircle2, TriangleAlert, Bell, Undo2, Landmark } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatFcfa, formatPercent } from '@/lib/format';

interface DashboardData {
  generatedAt: string;
  totals: {
    campaigns: number;
    entries: number;
    matched: number;
    discrepancy: number;
    matchRate: number;
  };
  volumeByPaymentMethod: Array<{ paymentMethod: string; count: number; amount: string }>;
  openDiscrepancies: number;
  discrepancyByType: Array<{ type: string; count: number }>;
  activeAlerts: number;
  alertsBySeverity: Array<{ severity: string; count: number }>;
  campaignsByStatus: Array<{ status: string; count: number }>;
  refunds: {
    count: number;
    amount: string;
    byMethod: Array<{ method: string; count: number; amount: string }>;
  };
  settlements: {
    due: string;
    received: string;
    outstanding: string;
    rate: number;
    series: Array<{ date: string; received: string; outstanding: string }>;
  };
}

const REFUND_METHOD_LABEL: Record<string, string> = {
  MOBILE_MONEY: 'Mobile money',
  BANK_TRANSFER: 'Virement bancaire',
  CASH: 'Espèces',
  CHEQUE: 'Chèque',
  OTHER: 'Autre',
};

const SEV_COLORS: Record<string, string> = {
  CRITICAL: 'hsl(var(--destructive))',
  WARNING: 'hsl(var(--warning))',
  INFO: 'hsl(var(--muted-foreground))',
};
const SEV_LABEL: Record<string, string> = {
  CRITICAL: 'Critique',
  WARNING: 'Avertissement',
  INFO: 'Info',
};

function Kpi({
  label,
  value,
  icon: Icon,
  tone,
}: {
  label: string;
  value: string | number;
  icon: React.ComponentType<{ className?: string }>;
  tone: string;
}) {
  return (
    <Card>
      <CardContent className="flex items-center gap-4 p-5">
        <div className={`flex h-11 w-11 items-center justify-center rounded-lg ${tone}`}>
          <Icon className="h-5 w-5" />
        </div>
        <div>
          <div className="text-xs uppercase tracking-wide text-muted-foreground">
            {label}
          </div>
          <div className="text-2xl font-semibold tabular-nums">{value}</div>
        </div>
      </CardContent>
    </Card>
  );
}

export function DashboardCharts() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState(false);

  async function load() {
    try {
      const res = await fetch('/api/backend/dashboard/summary', { cache: 'no-store' });
      if (!res.ok) return setError(true);
      setData(await res.json());
      setError(false);
    } catch {
      setError(true);
    }
  }

  useEffect(() => {
    void load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, []);

  if (error) return <p className="text-sm text-destructive">Tableau de bord indisponible.</p>;
  if (!data) return <p className="text-sm text-muted-foreground">Chargement…</p>;

  const sevData = data.alertsBySeverity.map((s) => ({
    ...s,
    label: SEV_LABEL[s.severity] ?? s.severity,
  }));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Campagnes" value={data.totals.campaigns} icon={FolderKanban} tone="bg-primary/15 text-primary" />
        <Kpi label="Taux de matching" value={formatPercent(data.totals.matchRate)} icon={CheckCircle2} tone="bg-success/15 text-success" />
        <Kpi label="Écarts ouverts" value={data.openDiscrepancies} icon={TriangleAlert} tone="bg-warning/15 text-warning" />
        <Kpi label="Alertes actives" value={data.activeAlerts} icon={Bell} tone="bg-destructive/15 text-destructive" />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Volume par moyen de paiement</CardTitle>
          </CardHeader>
          <CardContent>
            {data.volumeByPaymentMethod.length === 0 ? (
              <p className="py-16 text-center text-sm text-muted-foreground">
                Aucune donnée chargée. Créez une campagne et importez vos fichiers.
              </p>
            ) : (
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={data.volumeByPaymentMethod}>
                  <XAxis dataKey="paymentMethod" stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
                  <Tooltip
                    cursor={{ fill: 'hsl(var(--muted))' }}
                    formatter={(v: number, _n: string, item: { payload?: { amount?: string } }) => [
                      `${v} transaction(s) · ${formatFcfa(item.payload?.amount)}`,
                      'Volume',
                    ]}
                    contentStyle={{ background: 'hsl(var(--popover))', border: '1px solid hsl(var(--border))', borderRadius: '0.5rem', fontSize: '0.8rem' }}
                  />
                  <Bar dataKey="count" fill="hsl(var(--chart-1))" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Alertes par criticité</CardTitle>
          </CardHeader>
          <CardContent>
            {sevData.length === 0 ? (
              <p className="py-16 text-center text-sm text-muted-foreground">Aucune alerte active.</p>
            ) : (
              <ResponsiveContainer width="100%" height={260}>
                <PieChart>
                  <Pie data={sevData} dataKey="count" nameKey="label" innerRadius={55} outerRadius={85} paddingAngle={3}>
                    {sevData.map((s) => (
                      <Cell key={s.severity} fill={SEV_COLORS[s.severity] ?? 'hsl(var(--muted-foreground))'} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={{ background: 'hsl(var(--popover))', border: '1px solid hsl(var(--border))', borderRadius: '0.5rem', fontSize: '0.8rem' }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Undo2 className="h-4 w-4" /> Remboursements
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            Écarts Doublon et Manquant (partenaire) résolus par un remboursement validé par un superviseur.
          </p>
        </CardHeader>
        <CardContent>
          {data.refunds.count === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Aucun remboursement validé pour le moment.
            </p>
          ) : (
            <div className="grid gap-6 sm:grid-cols-[auto_1fr] sm:items-center">
              <div>
                <div className="text-3xl font-semibold tabular-nums">
                  {formatFcfa(data.refunds.amount)}
                </div>
                <div className="mt-1 text-sm text-muted-foreground">
                  {data.refunds.count} écart(s) remboursé(s)
                </div>
              </div>
              <div className="space-y-2">
                {data.refunds.byMethod.map((m) => {
                  const total = Number(data.refunds.amount) || 1;
                  const pct = Math.round((Number(m.amount) / total) * 100);
                  return (
                    <div key={m.method}>
                      <div className="flex justify-between text-xs">
                        <span className="font-medium">
                          {REFUND_METHOD_LABEL[m.method] ?? m.method}
                        </span>
                        <span className="tabular-nums text-muted-foreground">
                          {m.count} · {formatFcfa(m.amount)}
                        </span>
                      </div>
                      <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-primary"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Landmark className="h-4 w-4" /> Versements des partenaires
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            Ce que les partenaires ont déjà versé, face à ce qu'il leur reste à verser.
          </p>
        </CardHeader>
        <CardContent>
          {Number(data.settlements.due) === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Aucun montant dû pour le moment : rapprochez des règlements partenaires.
            </p>
          ) : (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-4">
                <div>
                  <div className="text-xs text-muted-foreground">Versé</div>
                  <div className="text-3xl font-semibold tabular-nums">
                    {formatPercent(data.settlements.rate)}
                  </div>
                  <div className="text-xs text-muted-foreground">du montant dû</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Dû</div>
                  <div className="text-lg font-semibold tabular-nums">
                    {formatFcfa(data.settlements.due)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Versé</div>
                  <div className="text-lg font-semibold tabular-nums text-success">
                    {formatFcfa(data.settlements.received)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Reste à verser</div>
                  <div className="text-lg font-semibold tabular-nums text-warning">
                    {formatFcfa(data.settlements.outstanding)}
                  </div>
                </div>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-success"
                  style={{ width: `${Math.round(data.settlements.rate * 100)}%` }}
                />
              </div>
              {data.settlements.series.length === 0 ? (
                <p className="py-4 text-center text-sm text-muted-foreground">
                  Aucun versement saisi : la courbe apparaîtra dès le premier.
                </p>
              ) : (
                <ResponsiveContainer width="100%" height={220}>
                  <AreaChart
                    data={data.settlements.series.map((p) => ({
                      date: p.date,
                      received: Number(p.received),
                      outstanding: Number(p.outstanding),
                    }))}
                  >
                    <XAxis dataKey="date" stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v: number) => v.toLocaleString('fr-FR')} width={90} />
                    <Tooltip
                      formatter={(v: number, name: string) => [
                        formatFcfa(String(v)),
                        name === 'received' ? 'Versé (cumulé)' : 'Reste à verser',
                      ]}
                      contentStyle={{ background: 'hsl(var(--popover))', border: '1px solid hsl(var(--border))', borderRadius: '0.5rem', fontSize: '0.8rem' }}
                    />
                    <Area type="monotone" dataKey="received" stackId="1" stroke="hsl(var(--success))" fill="hsl(var(--success) / 0.35)" />
                    <Area type="monotone" dataKey="outstanding" stackId="1" stroke="hsl(var(--warning))" fill="hsl(var(--warning) / 0.25)" />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
