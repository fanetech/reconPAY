import Link from 'next/link';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { getCurrentUser } from '@/lib/auth';
import { formatDate } from '@/lib/format';

export const dynamic = 'force-dynamic';

const BACKEND_URL =
  process.env.BACKEND_INTERNAL_URL ?? 'http://localhost:3001';

interface AuditItem {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  timestamp: string;
  user: { email: string; fullName: string; role: string } | null;
}

export default async function AuditPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  if (user.role !== 'SUPERVISOR' && user.role !== 'ADMIN') redirect('/discrepancies');

  const res = await fetch(`${BACKEND_URL}/api/audit?limit=200`, {
    headers: { cookie: cookies().toString() },
    cache: 'no-store',
  });
  const items: AuditItem[] = res.ok ? await res.json() : [];

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-6 py-10">
      <header>
        <Link href="/discrepancies" className="text-xs text-neutral-500 hover:text-neutral-300">
          ← Écarts
        </Link>
        <h1 className="text-2xl font-semibold">Piste d&apos;audit</h1>
        <p className="mt-1 text-sm text-neutral-400">
          Journal inaltérable des actions sensibles (RG-08, RG-13).
        </p>
      </header>

      <div className="overflow-x-auto rounded-lg border border-neutral-800">
        <table className="w-full text-left text-sm">
          <thead className="bg-neutral-900/60 text-neutral-400">
            <tr>
              <th className="px-3 py-2">Horodatage</th>
              <th className="px-3 py-2">Action</th>
              <th className="px-3 py-2">Entité</th>
              <th className="px-3 py-2">Utilisateur</th>
            </tr>
          </thead>
          <tbody>
            {items.map((a) => (
              <tr key={a.id} className="border-t border-neutral-800">
                <td className="px-3 py-2 text-neutral-500">{formatDate(a.timestamp)}</td>
                <td className="px-3 py-2 font-mono text-xs">{a.action}</td>
                <td className="px-3 py-2">{a.entityType}</td>
                <td className="px-3 py-2">
                  {a.user ? `${a.user.fullName} (${a.user.role})` : 'système'}
                </td>
              </tr>
            ))}
            {items.length === 0 && (
              <tr>
                <td colSpan={4} className="px-3 py-6 text-center text-neutral-500">
                  Aucune entrée d&apos;audit.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </main>
  );
}
