import Link from 'next/link';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { getCurrentUser, roleLabel } from '@/lib/auth';
import { formatDate } from '@/lib/format';
import { AlertActions } from '@/components/AlertActions';
import { AlertSparkline } from '@/components/AlertSparkline';
import { RunDetectionButton } from '@/components/RunDetectionButton';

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

const SEV_STYLE: Record<string, string> = {
  CRITICAL: 'border-red-500/40 bg-red-500/10 text-red-300',
  WARNING: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  INFO: 'border-neutral-600 bg-neutral-500/10 text-neutral-300',
};

const STATUS_LABEL: Record<string, string> = {
  OPEN: 'Ouverte',
  CONFIRMED: 'Confirmée',
  FALSE_POSITIVE: 'Faux positif',
  WATCHING: 'Sous surveillance',
};

export default async function AlertsPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const res = await fetch(`${BACKEND_URL}/api/anomalies`, {
    headers: { cookie: cookies().toString() },
    cache: 'no-store',
  });
  const alerts: Alert[] = res.ok ? await res.json() : [];

  return (
    <main className="mx-auto max-w-5xl space-y-8 px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link href="/" className="text-xs text-neutral-500 hover:text-neutral-300">
            ← Accueil
          </Link>
          <h1 className="text-2xl font-semibold">Alertes d&apos;anomalies</h1>
          <p className="mt-1 text-sm text-neutral-400">
            Détection IA — l&apos;humain qualifie et décide (RG-10).{' '}
            <span className="text-neutral-300">{roleLabel(user.role)}</span>
          </p>
        </div>
        <RunDetectionButton />
      </header>

      <section className="space-y-3">
        {alerts.length === 0 && (
          <p className="rounded-lg border border-neutral-800 p-6 text-center text-sm text-neutral-500">
            Aucune alerte. Lancez une détection.
          </p>
        )}

        {alerts.map((a) => {
          const ctx = a.context ?? {};
          const series = (ctx.series as { timestamp: string; value: number }[]) ?? [];
          return (
            <article
              key={a.id}
              className={`space-y-3 rounded-xl border p-4 ${SEV_STYLE[a.severity]}`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full border border-current px-2 py-0.5 text-xs font-semibold">
                      {a.severity}
                    </span>
                    <span className="text-sm font-medium">
                      {a.scope === 'CHANNEL'
                        ? `Canal ${String(ctx.channelCode ?? a.targetId)}`
                        : `Marchand ${String(ctx.merchantExternalId ?? a.targetId)}`}
                    </span>
                    <span className="text-xs text-neutral-400">
                      · {STATUS_LABEL[a.status] ?? a.status}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-neutral-300">
                    {String(ctx.explanation ?? '')}
                  </p>
                  <p className="mt-1 text-xs text-neutral-500">
                    score {a.score} · {formatDate(a.detectedAt)}
                  </p>
                </div>
                {a.scope === 'CHANNEL' && series.length > 1 && (
                  <AlertSparkline
                    series={series}
                    lower={Number(ctx.lower ?? 0)}
                    upper={Number(ctx.upper ?? 0)}
                  />
                )}
              </div>
              <AlertActions id={a.id} role={user.role} />
            </article>
          );
        })}
      </section>
    </main>
  );
}
