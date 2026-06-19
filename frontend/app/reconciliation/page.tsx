import Link from 'next/link';
import {
  fetchDiscrepancies,
  fetchReconStats,
  fetchReferenceData,
  fetchSessions,
} from '@/lib/api';
import { formatDate, formatPercent } from '@/lib/format';
import { RunReconciliationButton } from '@/components/RunReconciliationButton';
import { TransactionsTable } from '@/components/TransactionsTable';
import { DiscrepancyList } from '@/components/DiscrepancyList';

export const dynamic = 'force-dynamic';

function StatCard({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl border border-neutral-800 p-4">
      <div className="text-xs uppercase tracking-wide text-neutral-500">
        {label}
      </div>
      <div className="mt-1 text-2xl font-semibold">{value}</div>
    </div>
  );
}

export default async function ReconciliationPage() {
  const [stats, sessions, reference, discrepancies] = await Promise.all([
    fetchReconStats(),
    fetchSessions(),
    fetchReferenceData(),
    fetchDiscrepancies(),
  ]);

  const lastSession = sessions?.[0] ?? null;

  return (
    <main className="mx-auto max-w-6xl space-y-8 px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link href="/" className="text-xs text-neutral-500 hover:text-neutral-300">
            ← Accueil
          </Link>
          <h1 className="text-2xl font-semibold">Réconciliation</h1>
          <p className="mt-1 text-sm text-neutral-400">
            Rapprochement automatique transactions ↔ règlements partenaires.
          </p>
        </div>
        <RunReconciliationButton />
      </header>

      {/* Indicateurs */}
      <section className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <StatCard
          label="Taux de matching"
          value={lastSession ? formatPercent(lastSession.autoMatchRate) : '—'}
        />
        <StatCard label="Rapprochées" value={stats?.matched ?? '—'} />
        <StatCard label="En attente" value={stats?.pending ?? '—'} />
        <StatCard label="Écarts" value={stats?.openDiscrepancies ?? '—'} />
      </section>

      {/* Dernière session */}
      {lastSession && (
        <section className="rounded-xl border border-neutral-800 p-4 text-sm">
          <h2 className="mb-2 font-medium">Dernière session</h2>
          <div className="grid grid-cols-2 gap-2 text-neutral-400 sm:grid-cols-4">
            <span>Traités : {lastSession.totalProcessed}</span>
            <span>Appariés : {lastSession.matchedCount}</span>
            <span>Écarts : {lastSession.discrepancyCount}</span>
            <span>Terminée : {formatDate(lastSession.finishedAt)}</span>
          </div>
        </section>
      )}

      {/* Tableau filtrable */}
      <section className="space-y-3">
        <h2 className="text-lg font-medium">Transactions</h2>
        {reference ? (
          <TransactionsTable reference={reference} />
        ) : (
          <p className="text-sm text-red-400">Backend injoignable.</p>
        )}
      </section>

      {/* Écarts */}
      <section className="space-y-3">
        <h2 className="text-lg font-medium">
          Écarts détectés ({discrepancies?.length ?? 0})
        </h2>
        <DiscrepancyList items={discrepancies ?? []} />
      </section>
    </main>
  );
}
