import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCurrentUser, roleLabel } from '@/lib/auth';
import { DashboardCharts } from '@/components/DashboardCharts';

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const canRegulatory = user.role === 'SUPERVISOR' || user.role === 'ADMIN';

  return (
    <main className="mx-auto max-w-6xl space-y-8 px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link href="/" className="text-xs text-neutral-500 hover:text-neutral-300">
            ← Accueil
          </Link>
          <h1 className="text-2xl font-semibold">Tableau de bord</h1>
          <p className="mt-1 text-sm text-neutral-400">
            Pilotage temps quasi-réel · {roleLabel(user.role)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href="/api/backend/reports/daily.xlsx"
            className="rounded-lg border border-neutral-700 px-3 py-1.5 text-sm transition hover:bg-neutral-800"
          >
            Rapport Excel
          </a>
          {canRegulatory && (
            <a
              href="/api/backend/reports/daily.pdf"
              className="rounded-lg border border-neutral-700 px-3 py-1.5 text-sm transition hover:bg-neutral-800"
            >
              Rapport PDF (réglementaire)
            </a>
          )}
        </div>
      </header>

      <DashboardCharts />

      <nav className="flex flex-wrap gap-3 text-sm">
        <Link href="/reconciliation" className="text-blue-400 hover:underline">
          Réconciliation →
        </Link>
        <Link href="/discrepancies" className="text-blue-400 hover:underline">
          Écarts →
        </Link>
        <Link href="/alerts" className="text-blue-400 hover:underline">
          Alertes →
        </Link>
      </nav>
    </main>
  );
}
