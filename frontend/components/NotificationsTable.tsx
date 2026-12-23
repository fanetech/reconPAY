'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, MailCheck, MailX, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { SeverityBadge } from '@/components/status-badges';
import { formatDate } from '@/lib/format';

interface NotificationItem {
  id: string;
  campaignName: string | null;
  channel: string;
  severity: string;
  metric: string;
  targetLabel: string | null;
  subject: string;
  recipients: string[];
  status: string;
  errorMessage: string | null;
  sentAt: string;
}

interface CampaignFilter {
  campaignId: string;
  campaignName: string;
  count: number;
}

const ALL = '__all__';

const METRIC_LABEL: Record<string, string> = {
  autoMatchRate: 'Taux de rapprochement automatique',
  failureRateByPaymentMethod: "Taux d'échec par moyen de paiement",
  failureRateByCategory: "Taux d'échec par canal (ancienne règle)",
  openDiscrepancies: 'Écarts ouverts',
  avgLatencyDays: 'Latence moyenne',
  partnerOutstandingDays: 'Retard de versement partenaire',
  partnerOutstandingAmount: 'Montant non versé par un partenaire',
};

/** Historique des notifications envoyées, filtrable par campagne. */
export function NotificationsTable({
  campaigns,
}: {
  campaigns: CampaignFilter[];
}) {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [campaignId, setCampaignId] = useState<string>(ALL);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const query = campaignId === ALL ? '' : `?campaignId=${campaignId}`;
    const res = await fetch(`/api/backend/notifications${query}`, {
      cache: 'no-store',
    });
    if (res.ok) setItems(await res.json());
    setLoading(false);
  }, [campaignId]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Select value={campaignId} onValueChange={setCampaignId}>
            <SelectTrigger className="w-72">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Toutes les campagnes</SelectItem>
              {campaigns.map((c) => (
                <SelectItem key={c.campaignId} value={c.campaignId}>
                  {c.campaignName} ({c.count})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="text-sm text-muted-foreground">
            {items.length} notification(s)
          </span>
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={loading}>
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="h-4 w-4" />
          )}
          Actualiser
        </Button>
      </div>

      <div className="rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Envoyée le</TableHead>
              <TableHead>Criticité</TableHead>
              <TableHead>Motif</TableHead>
              <TableHead>Campagne</TableHead>
              <TableHead>Destinataires</TableHead>
              <TableHead>Statut</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((n) => (
              <TableRow key={n.id}>
                <TableCell className="whitespace-nowrap text-muted-foreground tabular-nums">
                  {formatDate(n.sentAt)}
                </TableCell>
                <TableCell>
                  <SeverityBadge severity={n.severity} />
                </TableCell>
                <TableCell>
                  <div className="font-medium">
                    {METRIC_LABEL[n.metric] ?? n.metric}
                  </div>
                  {n.targetLabel && (
                    <div className="text-xs text-muted-foreground">
                      {n.targetLabel}
                    </div>
                  )}
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {n.campaignName ?? '—'}
                </TableCell>
                <TableCell>
                  <div className="space-y-0.5">
                    {n.recipients.map((r) => (
                      <div key={r} className="text-xs">
                        {r}
                      </div>
                    ))}
                  </div>
                </TableCell>
                <TableCell>
                  {n.status === 'SENT' ? (
                    <Badge variant="success" className="gap-1">
                      <MailCheck className="h-3 w-3" />
                      Envoyée
                    </Badge>
                  ) : (
                    <span title={n.errorMessage ?? ''}>
                      <Badge variant="destructive" className="gap-1">
                        <MailX className="h-3 w-3" />
                        Échec
                      </Badge>
                    </span>
                  )}
                </TableCell>
              </TableRow>
            ))}
            {!loading && items.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={6}
                  className="py-10 text-center text-muted-foreground"
                >
                  Aucune notification envoyée pour ce périmètre.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
