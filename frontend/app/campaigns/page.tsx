import Link from 'next/link';
import { cookies } from 'next/headers';
import { ArrowRight } from 'lucide-react';
import { AppShell, PageHeader } from '@/components/app-shell';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { CreateCampaignDialog } from '@/components/campaign/CreateCampaignDialog';
import {
  CAMPAIGN_STATUS_LABEL,
  CAMPAIGN_TYPE_LABEL,
  type Campaign,
} from '@/lib/campaign';
import { formatDate } from '@/lib/format';

export const dynamic = 'force-dynamic';

const BACKEND_URL =
  process.env.BACKEND_INTERNAL_URL ?? 'http://localhost:3001';

export default async function CampaignsPage() {
  const res = await fetch(`${BACKEND_URL}/api/campaigns`, {
    headers: { cookie: cookies().toString() },
    cache: 'no-store',
  });
  const campaigns: Campaign[] = res.ok ? await res.json() : [];

  return (
    <AppShell>
      <PageHeader
        title="Campagnes de réconciliation"
        description="Chaque campagne regroupe ses sources, imports, règles et rapprochements."
        actions={<CreateCampaignDialog />}
      />

      <div className="p-8">
        {campaigns.length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center text-sm text-muted-foreground">
              Aucune campagne. Créez-en une pour démarrer.
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {campaigns.map((c) => (
              <Link key={c.id} href={`/campaigns/${c.id}`}>
                <Card className="h-full transition-colors hover:border-primary/40">
                  <CardContent className="space-y-3 p-5">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-medium leading-tight">{c.name}</span>
                      <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Badge variant="secondary">
                        {CAMPAIGN_TYPE_LABEL[c.type]}
                      </Badge>
                      <Badge variant="outline">
                        {CAMPAIGN_STATUS_LABEL[c.status]}
                      </Badge>
                      {c.category && <Badge variant="muted">{c.category}</Badge>}
                    </div>
                    <div className="flex gap-4 text-xs tabular-nums text-muted-foreground">
                      <span>{c._count?.sources ?? 0} sources</span>
                      <span>{c._count?.entries ?? 0} lignes</span>
                      <span>{c._count?.discrepancies ?? 0} écarts</span>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      Créée le {formatDate(c.createdAt)}
                    </div>
                  </CardContent>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
