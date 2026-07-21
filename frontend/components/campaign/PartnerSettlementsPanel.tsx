'use client';

import { useCallback, useEffect, useState } from 'react';
import { Landmark, Loader2, History, PlusCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatFcfa, formatDate } from '@/lib/format';
import type { Role } from '@/lib/auth';

interface PartnerBalance {
  sourceId: string;
  sourceLabel: string;
  due: string;
  received: string;
  outstanding: string;
  outstandingDays: number;
  oldestUncoveredDate: string | null;
}

interface Receipt {
  id: string;
  amount: string;
  receivedAt: string;
  reference: string | null;
  comment: string | null;
  createdAt: string;
}

/**
 * Suivi des versements réellement reçus par partenaire de paiement (une
 * source RIGHT = un partenaire). Un partenaire règle souvent en plusieurs
 * tranches : ce panneau affiche le solde (dû/versé/reste) et permet de
 * saisir chaque versement au fur et à mesure — le système ne fait jamais
 * d'action corrective automatique (RG-10), il constate et alerte.
 */
export function PartnerSettlementsPanel({
  campaignId,
  role,
}: {
  campaignId: string;
  role: Role;
}) {
  const [balances, setBalances] = useState<PartnerBalance[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const res = await fetch(
      `/api/backend/campaigns/${campaignId}/settlements/balances`,
      { cache: 'no-store' },
    );
    if (res.ok) setBalances(await res.json());
    setLoading(false);
  }, [campaignId]);

  useEffect(() => {
    void load();
  }, [load]);

  const canRecord = role === 'ANALYST' || role === 'SUPERVISOR';

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Solde de versement par partenaire (source côté droite) : montant
        reconnu par le rapprochement, versements reçus saisis manuellement, et
        reste à recevoir. Un partenaire peut régler en plusieurs tranches.
      </p>

      {loading ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            <Loader2 className="mx-auto h-5 w-5 animate-spin" />
          </CardContent>
        </Card>
      ) : balances.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Aucun partenaire (source droite) sur cette campagne.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {balances.map((b) => (
            <PartnerBalanceCard
              key={b.sourceId}
              campaignId={campaignId}
              balance={b}
              canRecord={canRecord}
              onChanged={load}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function PartnerBalanceCard({
  campaignId,
  balance,
  canRecord,
  onChanged,
}: {
  campaignId: string;
  balance: PartnerBalance;
  canRecord: boolean;
  onChanged: () => void;
}) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<Receipt[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    amount: '',
    receivedAt: new Date().toISOString().slice(0, 10),
    reference: '',
    comment: '',
  });

  async function loadHistory() {
    const res = await fetch(
      `/api/backend/campaigns/${campaignId}/sources/${balance.sourceId}/settlements`,
      { cache: 'no-store' },
    );
    if (res.ok) setHistory(await res.json());
  }

  async function toggleHistory() {
    const next = !historyOpen;
    setHistoryOpen(next);
    if (next) await loadHistory();
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/backend/campaigns/${campaignId}/sources/${balance.sourceId}/settlements`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            amount: form.amount,
            receivedAt: new Date(form.receivedAt).toISOString(),
            reference: form.reference || undefined,
            comment: form.comment || undefined,
          }),
        },
      );
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.message ?? 'Échec de la saisie');
      setForm({ amount: '', receivedAt: new Date().toISOString().slice(0, 10), reference: '', comment: '' });
      setFormOpen(false);
      onChanged();
      if (historyOpen) await loadHistory();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setBusy(false);
    }
  }

  const late = balance.outstandingDays > 0;

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Landmark className="h-4 w-4 text-muted-foreground" />
            {balance.sourceLabel}
          </CardTitle>
          {late && (
            <Badge variant={balance.outstandingDays > 15 ? 'destructive' : 'warning'}>
              Retard de {balance.outstandingDays} j
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Kpi label="Dû" value={formatFcfa(balance.due)} />
          <Kpi label="Versé" value={formatFcfa(balance.received)} />
          <Kpi
            label="Reste à recevoir"
            value={formatFcfa(balance.outstanding)}
            accent={late}
          />
        </div>

        {canRecord && (
          <div className="space-y-2">
            {!formOpen ? (
              <Button size="sm" variant="secondary" onClick={() => setFormOpen(true)}>
                <PlusCircle className="h-3.5 w-3.5" /> Saisir un versement
              </Button>
            ) : (
              <form onSubmit={submit} className="space-y-2 rounded-md border p-3">
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Montant (FCFA)</Label>
                    <Input
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={form.amount}
                      onChange={(e) => setForm({ ...form, amount: e.target.value })}
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Date de réception</Label>
                    <Input
                      type="date"
                      value={form.receivedAt}
                      onChange={(e) => setForm({ ...form, receivedAt: e.target.value })}
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Référence (optionnel)</Label>
                    <Input
                      value={form.reference}
                      onChange={(e) => setForm({ ...form, reference: e.target.value })}
                      placeholder="N° de virement"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Commentaire (optionnel)</Label>
                    <Input
                      value={form.comment}
                      onChange={(e) => setForm({ ...form, comment: e.target.value })}
                    />
                  </div>
                </div>
                {error && <p className="text-sm text-destructive">{error}</p>}
                <div className="flex items-center gap-2">
                  <Button type="submit" size="sm" disabled={busy}>
                    {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Enregistrer
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setFormOpen(false)}
                    disabled={busy}
                  >
                    Annuler
                  </Button>
                </div>
              </form>
            )}
          </div>
        )}

        <div className="rounded-md border">
          <button
            type="button"
            onClick={toggleHistory}
            className="flex w-full items-center gap-1.5 px-3 py-2 text-sm font-medium hover:bg-accent"
          >
            <History className="h-3.5 w-3.5" /> Historique des versements
          </button>
          {historyOpen && (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead className="text-right">Montant</TableHead>
                  <TableHead>Référence</TableHead>
                  <TableHead>Commentaire</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {history.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="text-center text-sm text-muted-foreground">
                      Aucun versement saisi.
                    </TableCell>
                  </TableRow>
                ) : (
                  history.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="text-muted-foreground">{formatDate(r.receivedAt)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatFcfa(r.amount)}</TableCell>
                      <TableCell className="font-mono text-xs">{r.reference ?? '—'}</TableCell>
                      <TableCell className="text-muted-foreground">{r.comment ?? '—'}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function Kpi({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="rounded-md border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`text-lg font-semibold tabular-nums ${accent ? 'text-warning' : ''}`}>
        {value}
      </p>
    </div>
  );
}
