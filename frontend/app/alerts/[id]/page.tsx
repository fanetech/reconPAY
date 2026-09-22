import Link from 'next/link';
import { redirect, notFound } from 'next/navigation';
import { cookies } from 'next/headers';
import { AppShell, PageHeader } from '@/components/app-shell';
import { getCurrentUser } from '@/lib/auth';
import { AlertsPanel } from '@/components/campaign/AlertsPanel';
import { CAMPAIGN_TYPE_LABEL, type Campaign } from '@/lib/campaign';

export const dynamic = 'force-dynamic';

const BACKEND_URL =
  process.env.BACKEND_INTERNAL_URL ?? 'http://localhost:3001';

export default async function CampaignAlertsPage({
  params,
}: {
  params: { id: string };
}) {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const res = await fetch(`${BACKEND_URL}/api/campaigns/${params.id}`, {
    headers: { cookie: cookies().toString() },
    cache: 'no-store',
  });
  if (!res.ok) notFound();
  const c: Campaign = await res.json();

  return (
    <AppShell>
      <PageHeader
        title={`Alertes — ${c.name}`}
        description={CAMPAIGN_TYPE_LABEL[c.type]}
        actions={
          <Link
            href="/alerts"
            className="text-sm text-muted-foreground hover:text-foreground"
          >
            ← Toutes les campagnes
          </Link>
        }
      />
      <div className="p-8">
        <AlertsPanel campaignId={c.id} role={user.role} userId={user.userId} />
      </div>
    </AppShell>
  );
}
