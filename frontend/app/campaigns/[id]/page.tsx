import Link from 'next/link';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { AppShell, PageHeader } from '@/components/app-shell';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { RulesEditor } from '@/components/campaign/RulesEditor';
import { ImportManager } from '@/components/campaign/ImportManager';
import { MatchManager } from '@/components/campaign/MatchManager';
import { ManualMatch } from '@/components/campaign/ManualMatch';
import { DiscrepancyWorkflow } from '@/components/campaign/DiscrepancyWorkflow';
import { AlertsPanel } from '@/components/campaign/AlertsPanel';
import { IndicatorsPanel } from '@/components/campaign/IndicatorsPanel';
import { PartnerSettlementsPanel } from '@/components/campaign/PartnerSettlementsPanel';
import { getCurrentUser } from '@/lib/auth';
import {
  CAMPAIGN_STATUS_LABEL,
  CAMPAIGN_TYPE_LABEL,
  type Campaign,
} from '@/lib/campaign';

export const dynamic = 'force-dynamic';

const BACKEND_URL =
  process.env.BACKEND_INTERNAL_URL ?? 'http://localhost:3001';

export default async function CampaignDetailPage({
  params,
}: {
  params: { id: string };
}) {
  const res = await fetch(`${BACKEND_URL}/api/campaigns/${params.id}`, {
    headers: { cookie: cookies().toString() },
    cache: 'no-store',
  });
  if (!res.ok) notFound();
  const c: Campaign & {
    _count?: { entries: number; discrepancies: number; runs: number };
  } = await res.json();

  const user = await getCurrentUser();
  // Nombre d'alertes ouvertes de la campagne (pour le badge de l'onglet).
  const alertsRes = await fetch(
    `${BACKEND_URL}/api/campaigns/${params.id}/alerts?status=OPEN`,
    { headers: { cookie: cookies().toString() }, cache: 'no-store' },
  );
  const openAlerts = alertsRes.ok ? ((await alertsRes.json()) as unknown[]).length : 0;

  return (
    <AppShell>
      <PageHeader
        title={c.name}
        description={CAMPAIGN_TYPE_LABEL[c.type]}
        actions={
          <Link href="/campaigns" className="text-sm text-muted-foreground hover:text-foreground">
            ← Toutes les campagnes
          </Link>
        }
      />

      <div className="space-y-6 p-8">
        <div className="flex flex-wrap gap-2">
          <Badge variant="secondary">{CAMPAIGN_TYPE_LABEL[c.type]}</Badge>
          <Badge variant="outline">{CAMPAIGN_STATUS_LABEL[c.status]}</Badge>
          {c.category && <Badge variant="muted">{c.category}</Badge>}
        </div>

        <Tabs defaultValue="rules">
          <TabsList>
            <TabsTrigger value="sources">Sources</TabsTrigger>
            <TabsTrigger value="match">Rapprochement</TabsTrigger>
            <TabsTrigger value="settlements">Versements</TabsTrigger>
            <TabsTrigger value="indicators">Pilotage</TabsTrigger>
            <TabsTrigger value="alerts">
              Alertes
              {openAlerts > 0 && (
                <span className="ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[11px] font-semibold text-destructive-foreground">
                  {openAlerts}
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger value="rules">Règles</TabsTrigger>
          </TabsList>

          <TabsContent value="sources">
            <ImportManager campaignId={c.id} role={user!.role} />
          </TabsContent>
          <TabsContent value="match">
            <div className="space-y-6">
              {/* Rapprochement automatique (run, stats, écarts détaillés + export). */}
              <MatchManager campaignId={c.id} />
              {/* Traitement des écarts : proposition d'ajustement puis
                  validation par un superviseur (RG-06/RG-07). */}
              <DiscrepancyWorkflow
                campaignId={c.id}
                role={user!.role}
                userId={user!.userId}
              />
              {/* Appariement manuel + suggestions par similarité sur les lignes non résolues. */}
              <ManualMatch campaignId={c.id} />
            </div>
          </TabsContent>
          <TabsContent value="settlements">
            <PartnerSettlementsPanel campaignId={c.id} role={user!.role} />
          </TabsContent>
          <TabsContent value="indicators">
            <IndicatorsPanel campaignId={c.id} />
          </TabsContent>
          <TabsContent value="alerts">
            <AlertsPanel campaignId={c.id} role={user!.role} userId={user!.userId} />
          </TabsContent>
          <TabsContent value="rules">
            <RulesEditor campaignId={c.id} rules={c.rules} />
          </TabsContent>
        </Tabs>
      </div>
    </AppShell>
  );
}
