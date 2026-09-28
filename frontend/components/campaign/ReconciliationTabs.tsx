'use client';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { MatchManager } from '@/components/campaign/MatchManager';
import { DiscrepancyWorkflow } from '@/components/campaign/DiscrepancyWorkflow';
import { ManualMatch } from '@/components/campaign/ManualMatch';
import type { Role } from '@/lib/auth';

/**
 * Onglet Rapprochement, subdivisé en trois sous-onglets : les deux tableaux
 * pouvaient afficher des centaines de lignes chacun (jusqu'à 945 écarts sur
 * une campagne réelle) — les empiler verticalement rendait la page très
 * longue à parcourir. Séparés, chacun garde son bandeau (lancement du run,
 * export…) sans être noyé sous l'autre.
 */
export function ReconciliationTabs({
  campaignId,
  role,
  userId,
}: {
  campaignId: string;
  role: Role;
  userId: string;
}) {
  return (
    <Tabs defaultValue="detected">
      <TabsList>
        <TabsTrigger value="detected">Écarts détectés</TabsTrigger>
        <TabsTrigger value="workflow">Traitement des écarts</TabsTrigger>
        <TabsTrigger value="manual">Appariement manuel</TabsTrigger>
      </TabsList>

      <TabsContent value="detected">
        {/* Rapprochement automatique (run, stats, écarts détaillés + export). */}
        <MatchManager campaignId={campaignId} />
      </TabsContent>
      <TabsContent value="workflow">
        {/* Traitement des écarts : proposition d'ajustement puis validation
            par un superviseur (RG-06/RG-07). */}
        <DiscrepancyWorkflow campaignId={campaignId} role={role} userId={userId} />
      </TabsContent>
      <TabsContent value="manual">
        {/* Appariement manuel + suggestions par similarité sur les lignes non résolues. */}
        <ManualMatch campaignId={campaignId} />
      </TabsContent>
    </Tabs>
  );
}
