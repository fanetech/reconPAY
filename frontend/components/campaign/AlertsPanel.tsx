'use client';

import { useCallback, useEffect, useState } from 'react';
import { Radar, Brain, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { AlertActions } from '@/components/AlertActions';
import { AlertSparkline } from '@/components/AlertSparkline';
import { SeverityBadge, AlertStatusBadge } from '@/components/status-badges';
import { formatDate } from '@/lib/format';
import type { Role } from '@/lib/auth';

interface Alert {
  id: string;
  scope: 'CHANNEL' | 'MERCHANT';
  targetId: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  score: number;
  status: string;
  detectedAt: string;
  note?: string | null;
  context: Record<string, unknown>;
}

const ACCENT: Record<string, string> = {
  CRITICAL: 'border-l-destructive',
  WARNING: 'border-l-warning',
  INFO: 'border-l-muted-foreground',
};

/** Détection + alertes d'UNE campagne (réutilisé page Alertes et onglet campagne). */
export function AlertsPanel({
  campaignId,
  role,
}: {
  campaignId: string;
  role: Role;
}) {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [busy, setBusy] = useState<null | 'detect' | 'retrain'>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/backend/campaigns/${campaignId}/anomalies`, {
      cache: 'no-store',
    });
    if (res.ok) setAlerts(await res.json());
  }, [campaignId]);

  // Met à jour le statut localement (retour immédiat) puis resynchronise
  // depuis le serveur pour récupérer la note d'investigation éventuelle.
  function onQualified(id: string, status: string) {
    setAlerts((prev) => prev.map((a) => (a.id === id ? { ...a, status } : a)));
    void load();
  }

  useEffect(() => {
    void load();
  }, [load]);

  async function detect() {
    setBusy('detect');
    setMsg(null);
    try {
      const res = await fetch(`/api/backend/campaigns/${campaignId}/anomalies/run`, {
        method: 'POST',
      });
      const d = await res.json();
      if (res.ok) setMsg(`${d.created} alerte(s) détectée(s).`);
      await load();
    } finally {
      setBusy(null);
    }
  }

  async function retrain() {
    setBusy('retrain');
    setMsg(null);
    try {
      const res = await fetch(`/api/backend/campaigns/${campaignId}/anomalies/retrain`, {
        method: 'POST',
      });
      const d = await res.json();
      if (res.ok)
        setMsg(
          d.retrained
            ? `Modèle réentraîné (${d.falsePositivesUsed} faux positif(s) intégré(s)).`
            : 'Service IA indisponible.',
        );
    } finally {
      setBusy(null);
    }
  }

  const canAct = role === 'ANALYST' || role === 'SUPERVISOR';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Détection IA sur le registre de la campagne — l’humain qualifie et
          décide (RG-10).
        </p>
        {canAct && (
          <div className="flex items-center gap-2">
            {msg && <span className="text-sm text-muted-foreground">{msg}</span>}
            <Button variant="outline" onClick={retrain} disabled={busy !== null}>
              {busy === 'retrain' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Brain className="h-4 w-4" />
              )}
              Réentraîner
            </Button>
            <Button onClick={detect} disabled={busy !== null}>
              {busy === 'detect' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Radar className="h-4 w-4" />
              )}
              Lancer la détection
            </Button>
          </div>
        )}
      </div>

      {alerts.length === 0 && (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Aucune alerte. Lancez la détection.
          </CardContent>
        </Card>
      )}

      {alerts.map((a) => {
        const ctx = a.context ?? {};
        const series = (ctx.series as { timestamp: string; value: number }[]) ?? [];
        // États terminaux → carte estompée. Les états intermédiaires
        // (confirmée, surveillance, escaladée) restent actifs.
        const qualified = a.status === 'RESOLVED' || a.status === 'FALSE_POSITIVE';
        return (
          <Card
            key={a.id}
            className={`border-l-4 ${ACCENT[a.severity]} ${qualified ? 'opacity-60' : ''}`}
          >
            <CardContent className="flex flex-wrap items-start justify-between gap-4 p-5">
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <SeverityBadge severity={a.severity} />
                  <span className="text-sm font-medium">
                    {a.scope === 'CHANNEL'
                      ? `Canal ${String(ctx.channelCode ?? a.targetId)}`
                      : `Contrepartie ${String(ctx.merchantExternalId ?? a.targetId)}`}
                  </span>
                  <AlertStatusBadge status={a.status} />
                </div>
                <p className="text-sm text-muted-foreground">
                  {String(ctx.explanation ?? '')}
                </p>
                <p className="text-xs tabular-nums text-muted-foreground">
                  score {a.score} · {formatDate(a.detectedAt)}
                </p>
                {a.note && (
                  <p className="rounded-md bg-muted/50 px-2 py-1 text-xs italic text-muted-foreground">
                    📝 {a.note}
                  </p>
                )}
                <AlertActions
                  id={a.id}
                  status={a.status}
                  role={role}
                  onChanged={(s) => onQualified(a.id, s)}
                />
              </div>
              {a.scope === 'CHANNEL' && series.length > 1 && (
                <AlertSparkline
                  series={series}
                  lower={Number(ctx.lower ?? 0)}
                  upper={Number(ctx.upper ?? 0)}
                />
              )}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
