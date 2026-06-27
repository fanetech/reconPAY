import { cookies } from 'next/headers';
import { AppShell, PageHeader } from '@/components/app-shell';
import { getCurrentUser } from '@/lib/auth';
import { formatDate } from '@/lib/format';
import { AlertActions } from '@/components/AlertActions';
import { AlertSparkline } from '@/components/AlertSparkline';
import { RunDetectionButton } from '@/components/RunDetectionButton';
import { RetrainButton } from '@/components/RetrainButton';
import { SeverityBadge, AlertStatusBadge } from '@/components/status-badges';
import { Card, CardContent } from '@/components/ui/card';

export const dynamic = 'force-dynamic';

const BACKEND_URL =
  process.env.BACKEND_INTERNAL_URL ?? 'http://localhost:3001';

interface Alert {
  id: string;
  scope: 'CHANNEL' | 'MERCHANT';
  targetId: string;
  metric: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  score: number;
  status: string;
  detectedAt: string;
  context: Record<string, unknown>;
}

const ACCENT: Record<string, string> = {
  CRITICAL: 'border-l-destructive',
  WARNING: 'border-l-warning',
  INFO: 'border-l-muted-foreground',
};

export default async function AlertsPage() {
  const user = await getCurrentUser();
  const res = await fetch(`${BACKEND_URL}/api/anomalies`, {
    headers: { cookie: cookies().toString() },
    cache: 'no-store',
  });
  const alerts: Alert[] = res.ok ? await res.json() : [];

  return (
    <AppShell>
      <PageHeader
        title="Alertes d'anomalies"
        description="Détection IA — l'humain qualifie et décide (RG-10). Aucune action automatique."
        actions={
          <div className="flex items-center gap-2">
            <RetrainButton />
            <RunDetectionButton />
          </div>
        }
      />

      <div className="space-y-4 p-8">
        {alerts.length === 0 && (
          <Card>
            <CardContent className="py-12 text-center text-sm text-muted-foreground">
              Aucune alerte. Lancez une détection.
            </CardContent>
          </Card>
        )}

        {alerts.map((a) => {
          const ctx = a.context ?? {};
          const series = (ctx.series as { timestamp: string; value: number }[]) ?? [];
          return (
            <Card key={a.id} className={`border-l-4 ${ACCENT[a.severity]}`}>
              <CardContent className="flex flex-wrap items-start justify-between gap-4 p-5">
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <SeverityBadge severity={a.severity} />
                    <span className="text-sm font-medium">
                      {a.scope === 'CHANNEL'
                        ? `Canal ${String(ctx.channelCode ?? a.targetId)}`
                        : `Marchand ${String(ctx.merchantExternalId ?? a.targetId)}`}
                    </span>
                    <AlertStatusBadge status={a.status} />
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {String(ctx.explanation ?? '')}
                  </p>
                  <p className="text-xs tabular-nums text-muted-foreground">
                    score {a.score} · {formatDate(a.detectedAt)}
                  </p>
                  <AlertActions id={a.id} role={user!.role} />
                </div>
                {a.scope === 'CHANNEL' && series.length > 1 && (
                  <AlertSparkline
                    series={series}
                    lower={Number(ctx.lower ?? 0)}
                    upper={Number(ctx.upper ?? 0)}
                  />
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </AppShell>
  );
}
