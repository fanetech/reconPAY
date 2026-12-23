'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  ArrowUpCircle,
  Eye,
  Gauge,
  Loader2,
  ShieldAlert,
  ShieldX,
} from 'lucide-react';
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
import { toast } from '@/lib/toast';
import { ConfirmDialog, type ConfirmRequest } from '@/components/ui/confirm-dialog';

interface Alert {
  id: string;
  scope: 'CAMPAIGN' | 'CHANNEL' | 'MERCHANT' | 'SOURCE' | 'PAYMENT_METHOD';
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
  const [allAlerts, setAllAlerts] = useState<Alert[]>([]);
  // Le superviseur arrive sur ce qui lui est escaladé ; le reste reste à un clic.
  const [showAll, setShowAll] = useState(role !== 'SUPERVISOR');
  const escalatedView = role === 'SUPERVISOR' && !showAll;
  const alerts = escalatedView
    ? allAlerts.filter((a) => a.status === 'ESCALATED')
    : allAlerts;
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState<AlertDetail | null>(null);
  // Sélection pour la qualification en lot. Seules les alertes encore
  // ouvertes sont sélectionnables : re-qualifier une décision déjà prise
  // effacerait le jugement de quelqu'un d'autre.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [batchBusy, setBatchBusy] = useState(false);
  // Note d'investigation commune, saisie une fois pour l'escalade du groupe.
  const [escalateNote, setEscalateNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/backend/campaigns/${campaignId}/alerts`, {
      cache: 'no-store',
    });
    if (res.ok) {
      setAllAlerts(await res.json());
      setSelected(new Set());
      setEscalateNote(null);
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
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);

  async function qualifyBatch(status: string) {
    if (selected.size === 0) return;
    setBatchBusy(true);
    try {
      const res = await fetch('/api/backend/alerts/qualify-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: [...selected], status }),
      });
      const d = await res.json();
      if (res.ok) {
        (d.updated > 0 ? toast.success : toast.info)(
          `${d.updated} alerte(s) qualifiée(s)` +
            (d.skipped > 0 ? `, ${d.skipped} ignorée(s) (déjà traitée(s))` : '.'),
        );
      } else {
        toast.error(Array.isArray(d.message) ? d.message.join(' ') : d.message);
      }
      await load();
    } finally {
      setBatchBusy(false);
    }
  }

  // Met à jour le statut localement (retour immédiat) puis resynchronise
  // depuis le serveur pour récupérer la note d'investigation éventuelle.
  function onQualified(id: string, status: string) {
    setAllAlerts((prev) => prev.map((a) => (a.id === id ? { ...a, status } : a)));
    void load();
  }

  useEffect(() => {
    void load();
  }, [load]);

  async function evaluate() {
    setBusy(true);
    try {
      const res = await fetch(`/api/backend/campaigns/${campaignId}/alerts/run`, {
        method: 'POST',
      });
      const d = await res.json();
      if (res.ok) {
        (d.created > 0 ? toast.success : toast.info)(
          `${d.created} alerte(s) déclenchée(s).`,
        );
      } else {
        toast.error(Array.isArray(d.message) ? d.message.join(' ') : d.message);
      }
      await load();
    } finally {
      setBusy(false);
    }
  }

  /** Escalade le groupe avec une note d'investigation unique. */
  async function escalateBatch() {
    if (selected.size === 0 || !escalateNote || escalateNote.trim().length < 5) return;
    setBatchBusy(true);
    try {
      const res = await fetch('/api/backend/alerts/escalate-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: [...selected], note: escalateNote.trim() }),
      });
      const d = await res.json();
      if (res.ok) {
        (d.escalated > 0 ? toast.success : toast.info)(
          `${d.escalated} alerte(s) escaladée(s)` +
            (d.skipped > 0
              ? `, ${d.skipped} ignorée(s) (à qualifier d'abord).`
              : '.'),
        );
      } else {
        toast.error(Array.isArray(d.message) ? d.message.join(' ') : d.message);
      }
      await load();
    } finally {
      setBatchBusy(false);
    }
  }

  const canAct = role === 'ANALYST' || role === 'SUPERVISOR';
  const openIds = alerts.filter((a) => a.status === 'OPEN').map((a) => a.id);
  // Escaladables : déjà examinées. Une alerte ouverte n'a pas été analysée,
  // un faux positif n'a rien à transmettre.
  const escalatableIds = alerts
    .filter((a) => a.status === 'CONFIRMED' || a.status === 'WATCHING')
    .map((a) => a.id);
  const selectableIds = [...openIds, ...escalatableIds];
  const allSelected =
    selectableIds.length > 0 && selected.size === selectableIds.length;
  // Ce que la sélection courante permet de faire.
  const selectedOpen = [...selected].filter((id) => openIds.includes(id)).length;
  const selectedEscalatable = [...selected].filter((id) =>
    escalatableIds.includes(id),
  ).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {escalatedView
            ? 'Alertes escaladées par les analystes, en attente de votre arbitrage.'
            : 'Alertes générées par le moteur de règles et de seuils.'}
        </p>
        {canAct && (
          <div className="flex items-center gap-2">
            {role === 'SUPERVISOR' && (
              <Button variant="outline" onClick={() => setShowAll((v) => !v)}>
                {showAll
                  ? 'Voir les escaladées'
                  : `Tout afficher (${allAlerts.length})`}
              </Button>
            )}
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

      {canAct && selectableIds.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/30 px-4 py-3">
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 cursor-pointer accent-primary"
              checked={allSelected}
              onChange={() =>
                setSelected(allSelected ? new Set() : new Set(selectableIds))
              }
            />
            Tout sélectionner
            <span className="text-muted-foreground">
              ({openIds.length} à qualifier, {escalatableIds.length} à escalader)
            </span>
          </label>

          {selected.size > 0 && (
            <>
              <span className="text-sm font-medium">
                {selected.size} sélectionnée(s)
              </span>
              <div className="flex flex-wrap gap-2">
                {/* Qualifications : sur les alertes encore ouvertes. */}
                {selectedOpen > 0 && (
                  <>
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
                      Confirmer ({selectedOpen})
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={batchBusy}
                      onClick={() =>
                        setConfirmRequest({
                          title: 'Marquer comme faux positifs ?',
                          description: `${selectedOpen} alerte(s) seront closes et ne seront plus relancées pour leurs cibles.`,
                          confirmLabel: 'Faux positif',
                          onConfirm: () => qualifyBatch('FALSE_POSITIVE'),
                        })
                      }
                    >
                      <ShieldX className="h-3.5 w-3.5" />
                      Faux positif ({selectedOpen})
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={batchBusy}
                      className="text-warning"
                      onClick={() => qualifyBatch('WATCHING')}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Surveiller ({selectedOpen})
                    </Button>
                  </>
                )}
                {/* Escalade : sur les alertes déjà qualifiées. */}
                {selectedEscalatable > 0 && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={batchBusy}
                    className="text-warning"
                    onClick={() => setEscalateNote(escalateNote ?? '')}
                  >
                    <ArrowUpCircle className="h-3.5 w-3.5" />
                    Escalader ({selectedEscalatable})
                  </Button>
                )}
              </div>
            </>
          )}

          {/* Note d'investigation commune au groupe escaladé. */}
          {escalateNote !== null && selectedEscalatable > 0 && (
            <div className="w-full space-y-2 border-t pt-3">
              <p className="text-sm">
                Escalader {selectedEscalatable} alerte(s) vers un superviseur,
                avec une note commune :
              </p>
              <textarea
                value={escalateNote}
                onChange={(e) => setEscalateNote(e.target.value)}
                placeholder="Note d'investigation (ex. incident partenaire confirmé, à arbitrer)…"
                className="h-20 w-full rounded-md border border-input bg-background p-2 text-sm"
              />
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  disabled={batchBusy || escalateNote.trim().length < 5}
                  onClick={escalateBatch}
                >
                  {batchBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Confirmer l&apos;escalade du groupe
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setEscalateNote(null)}
                >
                  Annuler
                </Button>
                {escalateNote.trim().length > 0 && escalateNote.trim().length < 5 && (
                  <span className="text-xs text-muted-foreground">
                    Note trop courte (5 caractères minimum).
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {alerts.length === 0 && (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            {escalatedView
              ? 'Aucune alerte escaladée en attente.'
              : 'Aucune alerte. Lancez une évaluation des seuils.'}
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
              // Les touches tapées dans un champ de la carte (note d'escalade)
              // remontent ici : seules celles visant la carte elle-même ouvrent le détail.
              if (e.target !== e.currentTarget) return;
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setDetail(a);
              }
            }}
            className={`cursor-pointer border-l-4 transition-colors hover:bg-muted/40 ${ACCENT[a.severity]} ${qualified ? 'opacity-60' : ''}`}
          >
            <CardContent className="flex flex-wrap items-start justify-between gap-4 p-5">
              {/* Sélection pour le lot : à qualifier (OPEN) ou à escalader
                  (déjà examinées). Les états terminaux ne bougent plus. */}
              {canAct && selectableIds.includes(a.id) && (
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
                      : a.scope === 'PAYMENT_METHOD'
                        ? `Moyen de paiement ${String(ctx.category ?? a.targetId)}`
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
              {(a.scope === 'CHANNEL' || a.scope === 'PAYMENT_METHOD') && series.length > 1 && (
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

      <AlertDetailDialog alert={detail} campaignId={campaignId} onClose={() => setDetail(null)} />
      <ConfirmDialog request={confirmRequest} onClose={() => setConfirmRequest(null)} />
    </div>
  );
}
