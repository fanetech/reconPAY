'use client';

import { useCallback, useEffect, useState } from 'react';
import { Gauge, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { AlertActions } from '@/components/AlertActions';
import {
  AlertDetailDialog,
  type AlertDetail,
} from '@/components/campaign/AlertDetailDialog';
import { AlertSparkline } from '@/components/AlertSparkline';
import { SeverityBadge, AlertStatusBadge } from '@/components/status-badges';
import { formatDate } from '@/lib/format';
import type { Role } from '@/lib/auth';

interface Alert {
  id: string;
  scope: 'CAMPAIGN' | 'CHANNEL' | 'MERCHANT' | 'SOURCE';
  targetId: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  status: string;
  detectedAt: string;
  note?: string | null;
  /** Auteur de l'escalade, pour la séparation des tâches à la clôture. */
  escalatedBy?: string | null;
  context: Record<string, unknown>;
}

const ACCENT: Record<string, string> = {
  CRITICAL: 'border-l-destructive',
  WARNING: 'border-l-warning',
  INFO: 'border-l-muted-foreground',
};

/** Alertes d'UNE campagne (réutilisé page Alertes et onglet campagne). */
export function AlertsPanel({
  campaignId,
  role,
  userId,
}: {
  campaignId: string;
  role: Role;
  /** Utilisateur courant : sert à masquer la clôture de sa propre escalade. */
  userId?: string;
}) {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [detail, setDetail] = useState<AlertDetail | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/backend/campaigns/${campaignId}/alerts`, {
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

  async function evaluate() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/backend/campaigns/${campaignId}/alerts/run`, {
        method: 'POST',
      });
      const d = await res.json();
      if (res.ok) setMsg(`${d.created} alerte(s) déclenchée(s).`);
      await load();
    } finally {
      setBusy(false);
    }
  }

  const canAct = role === 'ANALYST' || role === 'SUPERVISOR';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Alertes générées par le moteur de règles et de seuils.
        </p>
        {canAct && (
          <div className="flex items-center gap-2">
            {msg && <span className="text-sm text-muted-foreground">{msg}</span>}
            <Button onClick={evaluate} disabled={busy}>
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Gauge className="h-4 w-4" />
              )}
              Évaluer les seuils
            </Button>
          </div>
        )}
      </div>

      {alerts.length === 0 && (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Aucune alerte. Lancez une évaluation des seuils.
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
            role="button"
            tabIndex={0}
            onClick={() => setDetail(a)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setDetail(a);
              }
            }}
            className={`cursor-pointer border-l-4 transition-colors hover:bg-muted/40 ${ACCENT[a.severity]} ${qualified ? 'opacity-60' : ''}`}
          >
            <CardContent className="flex flex-wrap items-start justify-between gap-4 p-5">
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <SeverityBadge severity={a.severity} />
                  <span className="text-sm font-medium">
                    {a.scope === 'CAMPAIGN'
                      ? 'Campagne'
                      : a.scope === 'CHANNEL'
                        ? `Canal ${String(ctx.category ?? ctx.channelCode ?? a.targetId)}`
                        : a.scope === 'SOURCE'
                          ? `Partenaire ${String(ctx.sourceLabel ?? a.targetId)}`
                          : `Contrepartie ${String(ctx.merchantExternalId ?? a.targetId)}`}
                  </span>
                  <AlertStatusBadge status={a.status} />
                </div>
                <p className="text-sm text-muted-foreground">
                  {String(ctx.explanation ?? '')}
                </p>
                <p className="text-xs tabular-nums text-muted-foreground">
                  {formatDate(a.detectedAt)}
                </p>
                {a.note && (
                  <p className="rounded-md bg-muted/50 px-2 py-1 text-xs italic text-muted-foreground">
                    📝 {a.note}
                  </p>
                )}
                {/* Les actions restent sur la carte : un clic dessus ne
                    doit pas ouvrir le détail. */}
                <div onClick={(e) => e.stopPropagation()}>
                  <AlertActions
                    id={a.id}
                    status={a.status}
                    role={role}
                    escalatedBy={a.escalatedBy}
                    userId={userId}
                    onChanged={(s) => onQualified(a.id, s)}
                  />
                </div>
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

      <AlertDetailDialog alert={detail} onClose={() => setDetail(null)} />
    </div>
  );
}
