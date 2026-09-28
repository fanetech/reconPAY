'use client';

import { useState } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { RunControlBar } from '@/components/campaign/RunControlBar';
import { MatchManager } from '@/components/campaign/MatchManager';
import { DiscrepancyWorkflow } from '@/components/campaign/DiscrepancyWorkflow';
import { ManualMatch } from '@/components/campaign/ManualMatch';
import type { Role } from '@/lib/auth';

/**
 * Onglet Rapprochement. Le bandeau de lancement (mode + bouton) et les 4
 * indicateurs (Taux de matching, Rapprochées…) sont communs aux trois
 * sous-onglets — ils restent visibles au-dessus, pas enfermés dans
 * « Écarts détectés ».
 *
 * Sous-onglets : les deux tableaux pouvaient afficher des centaines de
 * lignes chacun (jusqu'à 945 écarts sur une campagne réelle) — les empiler
 * verticalement rendait la page très longue à parcourir.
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
  // Incrémenté après un run réussi, pour que la liste des écarts (dans
  // l'onglet actif ou non) se recharge — le run recalcule tout le registre.
  const [refreshKey, setRefreshKey] = useState(0);

  return (
    <div className="space-y-6">
      <RunControlBar
        campaignId={campaignId}
        onRunComplete={() => setRefreshKey((k) => k + 1)}
      />

      <Tabs defaultValue="detected">
        <TabsList>
          <TabsTrigger value="detected">Écarts détectés</TabsTrigger>
          <TabsTrigger value="workflow">Traitement des écarts</TabsTrigger>
          <TabsTrigger value="manual">Appariement manuel</TabsTrigger>
        </TabsList>

        <TabsContent value="detected">
          <MatchManager campaignId={campaignId} refreshKey={refreshKey} />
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
    </div>
  );
}
