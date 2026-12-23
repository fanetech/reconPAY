'use client';

import { useState } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { RunControlBar } from '@/components/campaign/RunControlBar';
import { DiscrepancyWorkflow } from '@/components/campaign/DiscrepancyWorkflow';
import { ManualMatch } from '@/components/campaign/ManualMatch';
import type { Role } from '@/lib/auth';

/**
 * Onglet Rapprochement. Le bandeau de lancement (mode + bouton) et les 4
 * indicateurs (Taux de matching, Rapprochées…) sont communs aux
 * sous-onglets : ils restent visibles au-dessus.
 *
 * « Traitement des écarts » est la seule liste d'écarts : elle couvre la
 * détection (type, explication du moteur) et le workflow, un onglet
 * « Écarts détectés » séparé n'aurait fait que doubler la même liste.
 */
export function ReconciliationTabs({
  campaignId,
  role,
  userId,
  defaultSubTab,
  defaultCategory,
  defaultPaymentMethod,
}: {
  campaignId: string;
  role: Role;
  userId: string;
  /** Sous-onglet initial ("workflow" ou "manual"), porté par ?subtab= —
      raccourci depuis une alerte de canal. */
  defaultSubTab?: string;
  /** Catégorie/canal à pré-filtrer à l'ouverture de « Traitement des écarts ». */
  defaultCategory?: string;
  defaultPaymentMethod?: string;
}) {
  // Incrémenté après un run réussi, pour que la liste des écarts se
  // recharge — le run recalcule tout le registre.
  const [refreshKey, setRefreshKey] = useState(0);

  return (
    <div className="space-y-6">
      <RunControlBar
        campaignId={campaignId}
        onRunComplete={() => setRefreshKey((k) => k + 1)}
      />

      <Tabs defaultValue={defaultSubTab === 'manual' ? 'manual' : 'workflow'}>
        <TabsList>
          <TabsTrigger value="workflow">Traitement des écarts</TabsTrigger>
          <TabsTrigger value="manual">Appariement manuel</TabsTrigger>
        </TabsList>

        <TabsContent value="workflow">
          {/* Traitement des écarts : proposition d'ajustement puis validation
              par un superviseur (RG-06/RG-07). */}
          <DiscrepancyWorkflow
            campaignId={campaignId}
            role={role}
            userId={userId}
            initialCategory={defaultCategory}
            initialPaymentMethod={defaultPaymentMethod}
            refreshKey={refreshKey}
          />
        </TabsContent>
        <TabsContent value="manual">
          {/* Appariement manuel + suggestions par similarité sur les lignes non résolues. */}
          <ManualMatch campaignId={campaignId} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
