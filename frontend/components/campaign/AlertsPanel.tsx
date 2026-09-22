'use client';

import { useCallback, useEffect, useState } from 'react';
import { Eye, Gauge, Loader2, ShieldAlert, ShieldX } from 'lucide-react';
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
  // Sélection pour la qualification en lot. Seules les alertes encore
  // ouvertes sont sélectionnables : re-qualifier une décision déjà prise
  // effacerait le jugement de quelqu'un d'autre.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [batchBusy, setBatchBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/backend/campaigns/${campaignId}/alerts`, {
      cache: 'no-store',
    });
    if (res.ok) {
      setAlerts(await res.json());
      setSelected(new Set());
    }
  }, [campaignId]);

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  /** Applique un même statut à la sélection (CU-11, en lot). */
  async function qualifyBatch(status: string) {
    if (selected.size === 0) return;
    setBatchBusy(true);
    setMsg(null);
    try {
      const res = await fetch('/api/backend/alerts/qualify-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: [...selected], status }),
      });
      const d = await res.json();
      if (res.ok) {
        setMsg(
          `${d.updated} alerte(s) qualifiée(s)` +
            (d.skipped > 0 ? `, ${d.skipped} ignorée(s) (déjà traitée(s))` : '.'),
        );
      } else {
        setMsg(Array.isArray(d.message) ? d.message.join(' ') : d.message);
      }
      await load();
    } finally {
      setBatchBusy(false);
    }
  }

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
  const openIds = alerts.filter((a) => a.status === 'OPEN').map((a) => a.id);
  const allSelected = openIds.length > 0 && selected.size === openIds.length;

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

      {canAct && openIds.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/30 px-4 py-3">
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 cursor-pointer accent-primary"
              checked={allSelected}
              onChange={() =>
                setSelected(allSelected ? new Set() : new Set(openIds))
              }
            />
            Tout sélectionner
            <span className="text-muted-foreground">
              ({openIds.length} alerte(s) ouverte(s))
            </span>
          </label>

          {selected.size > 0 && (
            <>
              <span className="text-sm font-medium">
                {selected.size} sélectionnée(s)
              </span>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={batchBusy}
                  className="text-destructive"
                  onClick={() => qualifyBatch('CONFIRMED')}
                >
                  {batchBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ShieldAlert className="h-3.5 w-3.5" />
                  )}
                  Confirmer
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={batchBusy}
                  onClick={() => qualifyBatch('FALSE_POSITIVE')}
                >
                  <ShieldX className="h-3.5 w-3.5" />
                  Faux positif
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={batchBusy}
                  className="text-warning"
                  onClick={() => qualifyBatch('WATCHING')}
                >
                  <Eye className="h-3.5 w-3.5" />
                  Surveiller
                </Button>
              </div>
              <span className="text-xs text-muted-foreground">
                L&apos;escalade et la clôture restent individuelles.
              </span>
            </>
          )}
        </div>
      )}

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
              {/* Sélection pour le lot : uniquement sur les alertes ouvertes. */}
              {canAct && a.status === 'OPEN' && (
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 cursor-pointer accent-primary"
                  checked={selected.has(a.id)}
                  onClick={(e) => e.stopPropagation()}
                  onChange={() => toggle(a.id)}
                  aria-label="Sélectionner cette alerte"
                />
              )}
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
