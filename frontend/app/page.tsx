import Link from 'next/link';
import { fetchAggregatedHealth } from '@/lib/api';
import { StatusBadge } from '@/components/StatusBadge';

// Toujours rendu dynamiquement : on veut le statut en temps réel.
export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const health = await fetchAggregatedHealth();
  const aiDep = health?.dependencies.aiService;

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center gap-8 px-6 py-16">
      <header>
        <h1 className="text-2xl font-semibold">
          Plateforme de réconciliation des paiements
        </h1>
        <p className="mt-2 text-sm text-neutral-400">
          Jalon J0 — vérification de l&apos;état des services
        </p>
      </header>

      <section className="space-y-3 rounded-xl border border-neutral-800 p-6">
        <div className="flex items-center justify-between">
          <span className="font-medium">Console (frontend)</span>
          <StatusBadge status="ok" />
        </div>

        <div className="flex items-center justify-between border-t border-neutral-800 pt-3">
          <span className="font-medium">API (backend)</span>
          {health ? (
            <StatusBadge status={health.status === 'down' ? 'down' : 'ok'} />
          ) : (
            <StatusBadge status="down" />
          )}
        </div>

        <div className="flex items-center justify-between border-t border-neutral-800 pt-3">
          <span className="font-medium">Service IA</span>
          {aiDep ? (
            <StatusBadge status={aiDep.status} />
          ) : (
            <StatusBadge status="down" />
          )}
        </div>
      </section>

      {!health && (
        <p className="text-sm text-red-400">
          Le backend est injoignable. Vérifiez que les conteneurs sont démarrés
          (<code className="text-neutral-300">docker-compose up</code>).
        </p>
      )}

      {health && (
        <p className="text-xs text-neutral-500">
          Dernière vérification : {new Date(health.timestamp).toLocaleString('fr-FR')}
        </p>
      )}

      <nav className="flex flex-wrap gap-3">
        <Link
          href="/dashboard"
          className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-500"
        >
          Tableau de bord →
        </Link>
        <Link
          href="/reconciliation"
          className="rounded-lg border border-neutral-700 px-4 py-2 text-sm font-medium transition hover:bg-neutral-800"
        >
          Réconciliation →
        </Link>
        <Link
          href="/discrepancies"
          className="rounded-lg border border-neutral-700 px-4 py-2 text-sm font-medium transition hover:bg-neutral-800"
        >
          Gestion des écarts →
        </Link>
        <Link
          href="/alerts"
          className="rounded-lg border border-neutral-700 px-4 py-2 text-sm font-medium transition hover:bg-neutral-800"
        >
          Alertes IA →
        </Link>
        <Link
          href="/login"
          className="rounded-lg border border-neutral-700 px-4 py-2 text-sm font-medium transition hover:bg-neutral-800"
        >
          Connexion
        </Link>
      </nav>
    </main>
  );
}
