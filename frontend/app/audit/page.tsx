import { redirect } from 'next/navigation';
import { AppShell, PageHeader } from '@/components/app-shell';
import { AuditLog } from '@/components/AuditLog';
import { getCurrentUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export default async function AuditPage() {
  const user = await getCurrentUser();
  if (user && user.role !== 'SUPERVISOR' && user.role !== 'ADMIN') {
    redirect('/dashboard');
  }

  return (
    <AppShell>
      <PageHeader
        title="Piste d'audit"
        description="Journal inaltérable des actions sensibles, filtrable par rôle, utilisateur, action et période."
      />
      <div className="p-8">
        <AuditLog />
      </div>
    </AppShell>
  );
}
