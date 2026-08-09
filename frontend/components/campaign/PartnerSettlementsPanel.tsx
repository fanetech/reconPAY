'use client';

import { useCallback, useEffect, useState } from 'react';
import { Landmark, Loader2, History, PlusCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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

interface CategoryBalance {
  category: string;
  due: string;
  received: string;
  outstanding: string;
}

interface CampaignTotals {
  due: string;
  received: string;
  outstanding: string;
}

interface Receipt {
  id: string;
  amount: string;
  receivedAt: string;
  category: string | null;
  reference: string | null;
  comment: string | null;
  createdAt: string;
}

/**
 * Suivi des versements réellement reçus par partenaire de paiement (une
 * source RIGHT = un partenaire). Un partenaire règle souvent en plusieurs
 * tranches, réparties par canal — ce panneau affiche le solde global de la
 * campagne, le détail par canal, et permet de saisir chaque versement (avec
 * le canal qu'il couvre) au fur et à mesure. RG-10 : le système ne fait
 * jamais d'action corrective automatique, il constate et alerte.
 */
export function PartnerSettlementsPanel({
  campaignId,
  role,
}: {
  campaignId: string;
  role: Role;
}) {
  const [totals, setTotals] = useState<CampaignTotals | null>(null);
  const [byCategory, setByCategory] = useState<CategoryBalance[]>([]);
  const [balances, setBalances] = useState<PartnerBalance[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const [summaryRes, balancesRes] = await Promise.all([
      fetch(`/api/backend/campaigns/${campaignId}/settlements/summary`, {
        cache: 'no-store',
      }),
      fetch(`/api/backend/campaigns/${campaignId}/settlements/balances`, {
        cache: 'no-store',
      }),
    ]);
    if (summaryRes.ok) {
      const s = await summaryRes.json();
      setTotals(s.totals);
      setByCategory(s.byCategory);
    }
    if (balancesRes.ok) setBalances(await balancesRes.json());
    setLoading(false);
  }, [campaignId]);

  useEffect(() => {
    void load();
  }, [load]);

  const canRecord = role === 'ANALYST' || role === 'SUPERVISOR';

  if (loading) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-muted-foreground">
          <Loader2 className="mx-auto h-5 w-5 animate-spin" />
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        Montant reconnu par le rapprochement, versements reçus saisis
        manuellement (par canal), et reste à recevoir. Un partenaire peut
        régler en plusieurs tranches.
      </p>

      {totals && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Kpi label="Dû (campagne)" value={formatFcfa(totals.due)} />
          <Kpi label="Versé (campagne)" value={formatFcfa(totals.received)} />
          <Kpi
            label="Reste à recevoir (campagne)"
            value={formatFcfa(totals.outstanding)}
            accent={BigInt(totals.outstanding || '0') > 0n}
          />
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Solde par canal</CardTitle>
        </CardHeader>
        <CardContent>
          {byCategory.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Aucune donnée de règlement reconnue pour l'instant.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Moyen de paiement</TableHead>
                  <TableHead className="text-right">Dû</TableHead>
                  <TableHead className="text-right">Versé</TableHead>
                  <TableHead className="text-right">Reste</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {byCategory.map((c) => (
                  <TableRow key={c.category}>
                    <TableCell>{c.category}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatFcfa(c.due)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatFcfa(c.received)}
                    </TableCell>
                    <TableCell
                      className={`text-right tabular-nums ${BigInt(c.outstanding || '0') > 0n ? 'text-warning' : ''}`}
                    >
                      {formatFcfa(c.outstanding)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {balances.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Aucun partenaire (source droite) sur cette campagne.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {balances.map((b) => (
            <PartnerCard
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

function PartnerCard({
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
  const [categories, setCategories] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    amount: '',
    receivedAt: new Date().toISOString().slice(0, 10),
    category: '',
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

  async function openForm() {
    setFormOpen(true);
    const res = await fetch(
      `/api/backend/campaigns/${campaignId}/sources/${balance.sourceId}/settlements/categories`,
      { cache: 'no-store' },
    );
    if (res.ok) {
      const list: string[] = await res.json();
      setCategories(list);
      setForm((f) => ({ ...f, category: list[0] ?? '' }));
    }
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
            category: form.category || undefined,
            reference: form.reference || undefined,
            comment: form.comment || undefined,
          }),
        },
      );
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.message ?? 'Échec de la saisie');
      setForm({
        amount: '',
        receivedAt: new Date().toISOString().slice(0, 10),
        category: '',
        reference: '',
        comment: '',
      });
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
        {canRecord && (
          <div className="space-y-2">
            {!formOpen ? (
              <Button size="sm" variant="secondary" onClick={openForm}>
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
                    <Label className="text-xs text-muted-foreground">Moyen de paiement</Label>
                    <Select
                      value={form.category}
                      onValueChange={(v) => setForm({ ...form, category: v })}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Choisir un canal" />
                      </SelectTrigger>
                      <SelectContent>
                        {categories.map((c) => (
                          <SelectItem key={c} value={c}>
                            {c}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Référence (optionnel)</Label>
                    <Input
                      value={form.reference}
                      onChange={(e) => setForm({ ...form, reference: e.target.value })}
                      placeholder="N° de virement"
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label className="text-xs text-muted-foreground">Commentaire (optionnel)</Label>
                    <Input
                      value={form.comment}
                      onChange={(e) => setForm({ ...form, comment: e.target.value })}
                    />
                  </div>
                </div>
                {error && <p className="text-sm text-destructive">{error}</p>}
                <div className="flex items-center gap-2">
                  <Button type="submit" size="sm" disabled={busy || !form.category}>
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
                  <TableHead>Moyen de paiement</TableHead>
                  <TableHead>Référence</TableHead>
                  <TableHead>Commentaire</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {history.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center text-sm text-muted-foreground">
                      Aucun versement saisi.
                    </TableCell>
                  </TableRow>
                ) : (
                  history.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="text-muted-foreground">{formatDate(r.receivedAt)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatFcfa(r.amount)}</TableCell>
                      <TableCell>{r.category ?? '—'}</TableCell>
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
