import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { AppShell, PageHeader } from '@/components/app-shell';
import { getCurrentUser } from '@/lib/auth';
import { NotificationsTable } from '@/components/NotificationsTable';

export const dynamic = 'force-dynamic';

const BACKEND_URL =
  process.env.BACKEND_INTERNAL_URL ?? 'http://localhost:3001';

interface CampaignFilter {
  campaignId: string;
  campaignName: string;
  count: number;
}

export default async function NotificationsPage() {
  const user = await getCurrentUser();
  if (user && user.role !== 'SUPERVISOR' && user.role !== 'ADMIN') {
    redirect('/dashboard');
  }

  const res = await fetch(`${BACKEND_URL}/api/notifications/campaigns`, {
    headers: { cookie: cookies().toString() },
    cache: 'no-store',
  });
  const campaigns: CampaignFilter[] = res.ok ? await res.json() : [];

  return (
    <AppShell>
      <PageHeader
        title="Notifications"
        description="Historique des notifications envoyées aux utilisateurs."
      />
      <div className="p-8">
        <NotificationsTable campaigns={campaigns} />
      </div>
    </AppShell>
  );
}
