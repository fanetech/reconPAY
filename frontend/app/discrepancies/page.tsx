import Link from 'next/link';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { getCurrentUser, roleLabel } from '@/lib/auth';
import { discrepancyLabel, formatDate, formatFcfa } from '@/lib/format';
import { DiscrepancyActions } from '@/components/DiscrepancyActions';
import { LogoutButton } from '@/components/LogoutButton';

export const dynamic = 'force-dynamic';

const BACKEND_URL =
  process.env.BACKEND_INTERNAL_URL ?? 'http://localhost:3001';

interface DiscrepancyItem {
  id: string;
  type: string;
  status: string;
  suggestedType: string | null;
  amountGap: string | null;
  comment: string | null;
  createdAt: string;
  transaction: { externalRef: string; amount: string } | null;
  settlement: { partnerRef: string; amount: string } | null;
}

const STATUS_LABEL: Record<string, string> = {
  OPEN: 'Ouvert',
  IN_PROGRESS: 'En cours',
  RESOLVED: 'Résolu',
  TO_ADJUST: 'À valider',
  DISCARDED: 'Écarté',
  ESCALATED: 'Escaladé',
};

async function fetchDiscrepancies(): Promise<DiscrepancyItem[]> {
  const res = await fetch(`${BACKEND_URL}/api/discrepancies`, {
    headers: { cookie: cookies().toString() },
    cache: 'no-store',
  });
  return res.ok ? res.json() : [];
}

export default async function DiscrepanciesPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const items = await fetchDiscrepancies();
  const toValidate = items.filter((d) => d.status === 'TO_ADJUST');

  return (
    <main className="mx-auto max-w-6xl space-y-8 px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link href="/" className="text-xs text-neutral-500 hover:text-neutral-300">
            ← Accueil
          </Link>
          <h1 className="text-2xl font-semibold">Gestion des écarts</h1>
          <p className="mt-1 text-sm text-neutral-400">
            Connecté : {user.fullName} —{' '}
            <span className="text-neutral-300">{roleLabel(user.role)}</span>
          </p>
        </div>
        <LogoutButton />
      </header>

      {/* File de validation — superviseur uniquement (§7) */}
      {user.role === 'SUPERVISOR' && (
        <section className="space-y-3 rounded-xl border border-amber-700/40 bg-amber-500/5 p-4">
          <h2 className="font-medium text-amber-300">
            Ajustements à valider ({toValidate.length})
          </h2>
          {toValidate.length === 0 ? (
            <p className="text-sm text-neutral-500">Aucun ajustement en attente.</p>
          ) : (
            <ul className="space-y-2">
              {toValidate.map((d) => (
                <li
                  key={d.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-800 p-3 text-sm"
                >
                  <span>
                    {discrepancyLabel(d.type)} —{' '}
                    <span className="font-mono text-xs">
                      {d.transaction?.externalRef ?? d.settlement?.partnerRef}
                    </span>
                  </span>
                  <DiscrepancyActions id={d.id} status={d.status} role={user.role} />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Liste de tous les écarts */}
      <section className="space-y-3">
        <h2 className="text-lg font-medium">Tous les écarts ({items.length})</h2>
        <div className="overflow-x-auto rounded-lg border border-neutral-800">
          <table className="w-full text-left text-sm">
            <thead className="bg-neutral-900/60 text-neutral-400">
              <tr>
                <th className="px-3 py-2">Type</th>
                <th className="px-3 py-2">Référence</th>
                <th className="px-3 py-2">Écart</th>
                <th className="px-3 py-2">Statut</th>
                <th className="px-3 py-2">Créé le</th>
                <th className="px-3 py-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((d) => (
                <tr key={d.id} className="border-t border-neutral-800">
                  <td className="px-3 py-2">{discrepancyLabel(d.suggestedType ?? d.type)}</td>
                  <td className="px-3 py-2 font-mono text-xs">
                    {d.transaction?.externalRef ?? d.settlement?.partnerRef ?? '—'}
                  </td>
                  <td className="px-3 py-2">{formatFcfa(d.amountGap)}</td>
                  <td className="px-3 py-2">{STATUS_LABEL[d.status] ?? d.status}</td>
                  <td className="px-3 py-2 text-neutral-500">{formatDate(d.createdAt)}</td>
                  <td className="px-3 py-2">
                    <DiscrepancyActions id={d.id} status={d.status} role={user.role} />
                  </td>
                </tr>
              ))}
              {items.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-6 text-center text-neutral-500">
                    Aucun écart.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Lien audit (superviseur/admin) */}
      {(user.role === 'SUPERVISOR' || user.role === 'ADMIN') && (
        <Link href="/audit" className="text-sm text-blue-400 hover:underline">
          Consulter la piste d&apos;audit →
        </Link>
      )}
    </main>
  );
}
