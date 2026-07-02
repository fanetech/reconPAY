import Link from 'next/link';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { ArrowRight, Bell } from 'lucide-react';
import { AppShell, PageHeader } from '@/components/app-shell';
import { getCurrentUser } from '@/lib/auth';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { CAMPAIGN_TYPE_LABEL, type CampaignType } from '@/lib/campaign';

export const dynamic = 'force-dynamic';

const BACKEND_URL =
  process.env.BACKEND_INTERNAL_URL ?? 'http://localhost:3001';

interface Row {
  id: string;
  name: string;
  type: CampaignType;
  openAlerts: number;
  criticalAlerts: number;
}

export default async function AlertsPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const res = await fetch(`${BACKEND_URL}/api/alerts/campaigns`, {
    headers: { cookie: cookies().toString() },
    cache: 'no-store',
  });
  const rows: Row[] = res.ok ? await res.json() : [];

  return (
    <AppShell>
      <PageHeader
        title="Alertes"
        description="Sélectionnez une campagne pour voir et qualifier ses alertes (moteur de règles et de seuils)."
      />
      <div className="p-8">
        {rows.length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center text-sm text-muted-foreground">
              Aucune campagne. Créez-en une et chargez des données.
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {rows.map((c) => (
              <Link key={c.id} href={`/alerts/${c.id}`}>
                <Card className="h-full transition-colors hover:border-primary/40">
                  <CardContent className="space-y-3 p-5">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-medium leading-tight">{c.name}</span>
                      {c.openAlerts > 0 ? (
                        <Badge
                          variant={c.criticalAlerts > 0 ? 'destructive' : 'warning'}
                          className="shrink-0"
                        >
                          <Bell className="mr-1 h-3 w-3" />
                          {c.openAlerts}
                        </Badge>
                      ) : (
                        <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                      )}
                    </div>
                    <Badge variant="secondary">{CAMPAIGN_TYPE_LABEL[c.type]}</Badge>
                    <div className="text-xs text-muted-foreground">
                      {c.openAlerts > 0
                        ? `${c.openAlerts} alerte(s) ouverte(s)${c.criticalAlerts > 0 ? `, dont ${c.criticalAlerts} critique(s)` : ''}`
                        : 'Aucune alerte ouverte'}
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
