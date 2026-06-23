import { redirect } from 'next/navigation';
import { AppShell, PageHeader } from '@/components/app-shell';
import { getCurrentUser } from '@/lib/auth';
import { ImportPanel } from '@/components/import/ImportPanel';

export const dynamic = 'force-dynamic';

export default async function ImportPage() {
  const user = await getCurrentUser();
  // Import réservé aux opérateurs (pas l'admin, qui configure mais n'opère pas).
  if (user && user.role === 'ADMIN') redirect('/dashboard');

  return (
    <AppShell>
      <PageHeader
        title="Import & réconciliation"
        description="Chargez les transactions et les règlements, puis lancez le rapprochement."
      />
      <div className="mx-auto max-w-3xl p-8">
        <ImportPanel />
      </div>
    </AppShell>
  );
}
