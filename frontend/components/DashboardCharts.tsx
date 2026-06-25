'use client';

import { useEffect, useState } from 'react';
import {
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
import { FolderKanban, CheckCircle2, TriangleAlert, Bell } from 'lucide-react';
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
  volumeByCategory: Array<{ category: string; count: number; amount: string }>;
  openDiscrepancies: number;
  discrepancyByType: Array<{ type: string; count: number }>;
  activeAlerts: number;
  alertsBySeverity: Array<{ severity: string; count: number }>;
  campaignsByStatus: Array<{ status: string; count: number }>;
}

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
            <CardTitle className="text-base">Volume par catégorie</CardTitle>
          </CardHeader>
          <CardContent>
            {data.volumeByCategory.length === 0 ? (
              <p className="py-16 text-center text-sm text-muted-foreground">
                Aucune donnée chargée. Créez une campagne et importez vos fichiers.
              </p>
            ) : (
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={data.volumeByCategory}>
                  <XAxis dataKey="category" stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} />
                  <Tooltip
                    cursor={{ fill: 'hsl(var(--muted))' }}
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
          <CardTitle className="text-base">Volume financier par catégorie</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {data.volumeByCategory.map((c) => (
              <div key={c.category} className="rounded-lg border p-3">
                <div className="text-sm font-medium">{c.category}</div>
                <div className="mt-1 text-xs tabular-nums text-muted-foreground">
                  {c.count} lignes · {formatFcfa(c.amount)}
                </div>
              </div>
            ))}
            {data.volumeByCategory.length === 0 && (
              <div className="col-span-full py-6 text-center text-sm text-muted-foreground">
                —
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
