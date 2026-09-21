import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { AppShell, PageHeader } from '@/components/app-shell';
import { getCurrentUser } from '@/lib/auth';
import { UserManager } from '@/components/admin/UserManager';
import { RuleManager } from '@/components/admin/RuleManager';
import { QualificationReport } from '@/components/admin/QualificationReport';

export const dynamic = 'force-dynamic';

const BACKEND_URL =
  process.env.BACKEND_INTERNAL_URL ?? 'http://localhost:3001';

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${BACKEND_URL}/api/${path}`, {
    headers: { cookie: cookies().toString() },
    cache: 'no-store',
  });
  return res.ok ? res.json() : ([] as unknown as T);
}

export default async function AdminPage() {
  const user = await getCurrentUser();
  if (user && user.role !== 'ADMIN') redirect('/dashboard');

  const [users, rules] = await Promise.all([
    get<Array<{ id: string; email: string; fullName: string; role: string; isActive: boolean }>>(
      'admin/users',
    ),
    get<Array<{ id: string; key: string; value: unknown; description: string | null; updatedAt: string }>>(
      'admin/rules',
    ),
  ]);

  return (
    <AppShell>
      <PageHeader
        title="Administration"
        description="Gestion des utilisateurs et paramétrage des règles métier (réservé ADMIN)."
      />
      <div className="space-y-10 p-8">
        <UserManager initialUsers={users} />
        <RuleManager rules={rules} />
        {/* RG-12 : le bilan de qualification éclaire l'ajustement des seuils
            édités juste au-dessus. */}
        <QualificationReport />
      </div>
    </AppShell>
  );
}
