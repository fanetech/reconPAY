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
import { formatFcfa, formatPercent } from '@/lib/format';

interface DashboardData {
  generatedAt: string;
  totals: {
    transactions: number;
    matched: number;
    pending: number;
    discrepancy: number;
    matchRate: number;
  };
  volumeByChannel: Array<{ channel: string; count: number; amount: string }>;
  openDiscrepancies: number;
  discrepancyByType: Array<{ type: string; count: number }>;
  activeAlerts: number;
  alertsBySeverity: Array<{ severity: string; count: number }>;
  channelHealth: Array<{ channel: string; status: string }>;
}

const SEV_COLORS: Record<string, string> = {
  CRITICAL: '#ef4444',
  WARNING: '#f59e0b',
  INFO: '#9ca3af',
};

function Card({
  label,
  value,
  accent,
}: {
  label: string;
  value: string | number;
  accent?: string;
}) {
  return (
    <div className="rounded-xl border border-neutral-800 p-4">
      <div className="text-xs uppercase tracking-wide text-neutral-500">
        {label}
      </div>
      <div className={`mt-1 text-2xl font-semibold ${accent ?? ''}`}>{value}</div>
    </div>
  );
}

export function DashboardCharts() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState(false);

  async function load() {
    try {
      const res = await fetch('/api/backend/dashboard/summary', {
        cache: 'no-store',
      });
      if (!res.ok) {
        setError(true);
        return;
      }
      setData(await res.json());
      setError(false);
    } catch {
      setError(true);
    }
  }

  useEffect(() => {
    void load();
    // Rafraîchissement ≤ 1 min (ENF-03).
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, []);

  if (error) {
    return <p className="text-sm text-red-400">Tableau de bord indisponible.</p>;
  }
  if (!data) {
    return <p className="text-sm text-neutral-500">Chargement…</p>;
  }

  return (
    <div className="space-y-6">
      {/* Indicateurs clés */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Card label="Transactions" value={data.totals.transactions} />
        <Card
          label="Taux de matching"
          value={formatPercent(data.totals.matchRate)}
          accent="text-green-400"
        />
        <Card
          label="Écarts ouverts"
          value={data.openDiscrepancies}
          accent="text-amber-400"
        />
        <Card
          label="Alertes actives"
          value={data.activeAlerts}
          accent="text-red-400"
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Volume par canal */}
        <div className="rounded-xl border border-neutral-800 p-4">
          <h3 className="mb-3 text-sm font-medium text-neutral-300">
            Volume par canal
          </h3>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={data.volumeByChannel}>
              <XAxis dataKey="channel" stroke="#9ca3af" fontSize={11} />
              <YAxis stroke="#9ca3af" fontSize={11} />
              <Tooltip
                contentStyle={{
                  background: '#171717',
                  border: '1px solid #404040',
                }}
              />
              <Bar dataKey="count" fill="#60a5fa" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Alertes par sévérité */}
        <div className="rounded-xl border border-neutral-800 p-4">
          <h3 className="mb-3 text-sm font-medium text-neutral-300">
            Alertes actives par criticité
          </h3>
          {data.alertsBySeverity.length === 0 ? (
            <p className="py-12 text-center text-sm text-neutral-500">
              Aucune alerte active.
            </p>
          ) : (
            <ResponsiveContainer width="100%" height={220}>
              <PieChart>
                <Pie
                  data={data.alertsBySeverity}
                  dataKey="count"
                  nameKey="severity"
                  outerRadius={80}
                  label={(e) => `${e.severity}: ${e.count}`}
                >
                  {data.alertsBySeverity.map((s) => (
                    <Cell
                      key={s.severity}
                      fill={SEV_COLORS[s.severity] ?? '#9ca3af'}
                    />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Santé des canaux */}
      <div className="rounded-xl border border-neutral-800 p-4">
        <h3 className="mb-3 text-sm font-medium text-neutral-300">
          Santé des canaux
        </h3>
        <div className="flex flex-wrap gap-3">
          {data.channelHealth.map((c) => (
            <div
              key={c.channel}
              className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
                c.status === 'OK'
                  ? 'border-green-500/30 bg-green-500/10 text-green-300'
                  : 'border-red-500/30 bg-red-500/10 text-red-300'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  c.status === 'OK' ? 'bg-green-400' : 'bg-red-400'
                }`}
              />
              {c.channel} — {c.status === 'OK' ? 'OK' : 'Dégradé'}
            </div>
          ))}
        </div>
      </div>

      <p className="text-xs text-neutral-600">
        Volume total par canal :{' '}
        {data.volumeByChannel
          .map((c) => `${c.channel} ${formatFcfa(c.amount)}`)
          .join(' · ')}
      </p>
    </div>
  );
}
