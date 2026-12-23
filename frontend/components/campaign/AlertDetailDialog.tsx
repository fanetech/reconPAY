'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Loader2, Search, X } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ReconBadge, SeverityBadge, AlertStatusBadge } from '@/components/status-badges';
import { formatDate, formatFcfa } from '@/lib/format';

export interface AlertDetail {
  id: string;
  scope: 'CAMPAIGN' | 'CHANNEL' | 'MERCHANT' | 'SOURCE' | 'PAYMENT_METHOD';
  targetId: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  status: string;
  detectedAt: string;
  note?: string | null;
  context: Record<string, unknown>;
}

interface AlertEntry {
  id: string;
  side: string;
  externalRef: string;
  matchingKey: string;
  amount: string;
  valueDate: string;
  status: string;
  category: string | null;
  counterparty: string | null;
}

const OPERATOR_LABEL: Record<string, string> = {
  GT: '>',
  GTE: '≥',
  LT: '<',
  LTE: '≤',
  EQ: '=',
};

const METRIC_LABEL: Record<string, string> = {
  autoMatchRate: 'Taux de rapprochement automatique',
  failureRateByPaymentMethod: "Taux d'échec par moyen de paiement",
  failureRateByCategory: "Taux d'échec par canal (ancienne règle)",
  openDiscrepancies: 'Écarts ouverts',
  avgLatencyDays: 'Latence moyenne',
  partnerOutstandingDays: 'Retard de versement partenaire',
  partnerOutstandingAmount: 'Montant non versé par un partenaire',
};

/** Les métriques exprimées en taux s'affichent en pourcentage. */
const isRate = (m: string): boolean =>
  m === 'autoMatchRate' || m === 'failureRateByPaymentMethod' || m === 'failureRateByCategory';

function formatMetricValue(metric: string, value: number): string {
  if (isRate(metric)) return `${Math.round(value * 1000) / 10} %`;
  if (metric === 'partnerOutstandingAmount') return formatFcfa(String(value));
  return String(value);
}

/** Ligne d'un tableau descriptif (libellé à gauche, valeur à droite). */
function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b py-2 last:border-0">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-right text-sm font-medium">{children}</span>
    </div>
  );
}

/**
 * Détail d'une alerte : la règle qui l'a déclenchée, puis les lignes du
 * registre à son origine. Une alerte porte un agrégat (canal, partenaire),
 * jamais une transaction — on redescend donc au périmètre évalué, avec une
 * recherche par référence ou clé de rapprochement.
 */
export function AlertDetailDialog({
  alert,
  campaignId,
  onClose,
}: {
  alert: AlertDetail | null;
  campaignId: string;
  onClose: () => void;
}) {
  const [entries, setEntries] = useState<AlertEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);

  const alertId = alert?.id;

  const load = useCallback(
    async (ref: string) => {
      if (!alertId) return;
      setLoading(true);
      try {
        const query = ref.trim() ? `?ref=${encodeURIComponent(ref.trim())}` : '';
        const res = await fetch(`/api/backend/alerts/${alertId}/entries${query}`, {
          cache: 'no-store',
        });
        if (res.ok) {
          const d: { total: number; entries: AlertEntry[] } = await res.json();
          setEntries(d.entries);
          setTotal(d.total);
        }
      } finally {
        setLoading(false);
      }
    },
    [alertId],
  );

  // À l'ouverture d'une alerte : on repart d'une recherche vierge.
  useEffect(() => {
    if (!alertId) return;
    setSearch('');
    void load('');
  }, [alertId, load]);

  if (!alert) return null;

  const ctx = alert.context ?? {};
  const metric = String(ctx.metric ?? '');
  const operator = String(ctx.operator ?? '');
  const observed = Number(ctx.observed ?? 0);
  const threshold = Number(ctx.threshold ?? 0);
  const windowMinutes = Number(ctx.windowMinutes ?? 0);

  const target =
    alert.scope === 'CAMPAIGN'
      ? 'Toute la campagne'
      : alert.scope === 'PAYMENT_METHOD'
        ? `Moyen de paiement ${String(ctx.category ?? alert.targetId)}`
        : alert.scope === 'CHANNEL'
        ? `Canal ${String(ctx.category ?? alert.targetId)}`
        : alert.scope === 'SOURCE'
          ? `Partenaire ${String(ctx.sourceLabel ?? alert.targetId)}`
          : String(alert.targetId);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            <SeverityBadge severity={alert.severity} />
            {METRIC_LABEL[metric] ?? metric}
            <AlertStatusBadge status={alert.status} />
          </DialogTitle>
        </DialogHeader>

        <p className="text-sm text-muted-foreground">
          {String(ctx.explanation ?? '')}
        </p>

        {/* La règle, dépliée : c'est ce qui rend l'alerte vérifiable à la main. */}
        <div className="rounded-lg border p-4">
          <h3 className="mb-2 text-sm font-semibold">Règle déclenchée</h3>
          <Row label="Périmètre">{target}</Row>
          <Row label="Valeur observée">
            <span className="tabular-nums">
              {formatMetricValue(metric, observed)}
            </span>
          </Row>
          <Row label="Condition">
            <span className="tabular-nums">
              {OPERATOR_LABEL[operator] ?? operator}{' '}
              {formatMetricValue(metric, threshold)}
            </span>
          </Row>
          <Row label="Fenêtre de persistance">
            {windowMinutes > 0 ? `${windowMinutes} min` : 'Déclenchement immédiat'}
          </Row>
          <Row label="Détectée le">{formatDate(alert.detectedAt)}</Row>
          {alert.note && <Row label="Note d'investigation">{alert.note}</Row>}
        </div>

        {/* Raccourci vers les écarts du moyen de paiement concerné : un taux d'échec
            élevé se résout en traitant les écarts, pas en relisant l'alerte. */}
        {(alert.scope === 'PAYMENT_METHOD' || alert.scope === 'CHANNEL') && (
          // Plain anchor: next/link to the same page would keep the open tab and filter.
          <a
            href={`/campaigns/${campaignId}?tab=match&subtab=workflow&${alert.scope === 'PAYMENT_METHOD' ? 'paymentMethod' : 'category'}=${encodeURIComponent(String(ctx.category ?? alert.targetId))}`}
            className="flex w-fit items-center gap-1.5 text-sm text-primary hover:underline"
          >
            Voir les écarts {alert.scope === 'PAYMENT_METHOD' ? 'du moyen de paiement' : 'du canal'} {String(ctx.category ?? alert.targetId)}
            <ArrowRight className="h-3.5 w-3.5" />
          </a>
        )}

        {/* Les lignes du registre à l'origine de l'alerte. */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-semibold">
              Lignes concernées
              <span className="ml-2 font-normal text-muted-foreground">
                {total} ligne(s)
              </span>
            </h3>
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void load(search)}
                placeholder="Référence ou clé de rapprochement"
                className="w-72 pl-8 pr-8"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    void load('');
                  }}
                  className="absolute right-2 top-2.5 text-muted-foreground hover:text-foreground"
                  aria-label="Effacer la recherche"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void load(search)}
              disabled={loading}
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Search className="h-4 w-4" />
              )}
              Rechercher
            </Button>
          </div>

          <div className="rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Référence</TableHead>
                  <TableHead>Clé de rapprochement</TableHead>
                  <TableHead>Côté</TableHead>
                  <TableHead className="text-right">Montant</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Statut</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {entries.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell className="font-mono text-xs">
                      {e.externalRef}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">
                      {e.matchingKey}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {e.side === 'LEFT' ? 'Gauche' : 'Droite'}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatFcfa(e.amount)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground tabular-nums">
                      {formatDate(e.valueDate)}
                    </TableCell>
                    <TableCell>
                      <ReconBadge status={e.status} />
                    </TableCell>
                  </TableRow>
                ))}
                {!loading && entries.length === 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={6}
                      className="py-8 text-center text-sm text-muted-foreground"
                    >
                      {search
                        ? 'Aucune ligne ne correspond à cette référence.'
                        : 'Aucune ligne rattachée à cette alerte.'}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>

          {total > entries.length && !search && (
            <p className="text-xs text-muted-foreground">
              Les {entries.length} premières lignes sont affichées (écarts en
              tête). Utilisez la recherche pour retrouver une référence précise.
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
