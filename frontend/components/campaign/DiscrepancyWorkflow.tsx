'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, RefreshCw, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PaginationBar } from '@/components/pagination-bar';
import { Input } from '@/components/ui/input';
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
import {
  DiscrepancyStatusBadge,
  DiscrepancyTypeBadge,
} from '@/components/status-badges';
import { formatFcfa, formatDate } from '@/lib/format';
import type { Role } from '@/lib/auth';

interface Discrepancy {
  id: string;
  type: string;
  status: string;
  amountGap: string | null;
  assignedTo: string | null;
  resolvedBy: string | null;
  validatedBy: string | null;
  comment: string | null;
  updatedAt: string;
}

const ALL = '__all__';

const STATUS_FILTERS: Array<{ value: string; label: string }> = [
  { value: ALL, label: 'Tous les écarts' },
  { value: 'OPEN', label: 'Ouverts' },
  { value: 'IN_PROGRESS', label: 'En cours' },
  { value: 'TO_ADJUST', label: 'À valider' },
  { value: 'RESOLVED', label: 'Résolus' },
  { value: 'DISCARDED', label: 'Écartés' },
  { value: 'ESCALATED', label: 'Escaladés' },
];

/**
 * Traitement des écarts et validation des ajustements financiers.
 *
 * Un ajustement financier acte qu'un écart de montant est justifié et clôture
 * la ligne. Deux règles l'encadrent : la validation revient au superviseur
 * (RG-06) et nul ne valide sa propre proposition (RG-07). L'interface rend
 * cette seconde règle visible plutôt que de se contenter d'un refus serveur.
 */
export function DiscrepancyWorkflow({
  campaignId,
  role,
  userId,
}: {
  campaignId: string;
  role: Role;
  userId: string;
}) {
  const [items, setItems] = useState<Discrepancy[]>([]);
  const [status, setStatus] = useState(ALL);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const PAGE_SIZE = 30;
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);

  // Saisie du formulaire de proposition, par écart.
  const [form, setForm] = useState<{ id: string; amount: string; comment: string } | null>(
    null,
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(PAGE_SIZE),
      });
      if (status !== ALL) params.set('status', status);
      const res = await fetch(
        `/api/backend/campaigns/${campaignId}/discrepancies?${params}`,
        { cache: 'no-store' },
      );
      if (res.ok) {
        const d = await res.json();
        setItems(d.items);
        setTotal(d.total);
      }
    } finally {
      setLoading(false);
    }
  }, [campaignId, status, page]);

  useEffect(() => {
    void load();
  }, [load]);

  // Changer de filtre revient à la première page : la page 3 du filtre
  // précédent n'a pas de sens pour un nouveau filtre.
  useEffect(() => {
    setPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  async function act(
    id: string,
    action: string,
    body?: Record<string, unknown>,
  ): Promise<void> {
    setBusyId(id);
    setError(null);
    try {
      const res = await fetch(
        `/api/backend/campaigns/${campaignId}/discrepancies/${id}/${action}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body ?? {}),
        },
      );
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        // Le message serveur porte la raison métier (séparation des tâches,
        // statut incompatible…) : on l'affiche tel quel.
        setError(
          Array.isArray(d.message) ? d.message.join(' ') : d.message ?? 'Action refusée.',
        );
      } else {
        setForm(null);
        await load();
      }
    } finally {
      setBusyId(null);
    }
  }

  const canTreat = role === 'ANALYST' || role === 'SUPERVISOR';
  const isSupervisor = role === 'SUPERVISOR';

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
        <div>
          <CardTitle>Traitement des écarts</CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">
            Un ajustement financier est proposé par l&apos;instructeur puis
            validé par un superviseur, qui ne peut pas valider le sien.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATUS_FILTERS.map((f) => (
                <SelectItem key={f.value} value={f.value}>
                  {f.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" size="sm" onClick={load} disabled={loading}>
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            Actualiser
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        {error && (
          <p className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            {error}
          </p>
        )}

        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Type</TableHead>
                <TableHead>Statut</TableHead>
                <TableHead className="text-right">Montant d&apos;écart</TableHead>
                <TableHead>Justification</TableHead>
                <TableHead>Mise à jour</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((d) => {
                const busy = busyId === d.id;
                // RG-07 rendu visible : le proposant ne voit pas les boutons
                // de validation, avec l'explication à la place.
                const isOwnProposal = d.resolvedBy === userId;
                const awaitingValidation = d.status === 'TO_ADJUST';
                const instructing =
                  d.status === 'OPEN' || d.status === 'IN_PROGRESS';

                return (
                  <TableRow key={d.id}>
                    <TableCell>
                      <DiscrepancyTypeBadge type={d.type} />
                    </TableCell>
                    <TableCell>
                      <DiscrepancyStatusBadge status={d.status} />
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {d.amountGap ? formatFcfa(d.amountGap) : '—'}
                    </TableCell>
                    <TableCell className="max-w-xs text-xs text-muted-foreground">
                      {d.comment ?? '—'}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">
                      {formatDate(d.updatedAt)}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {canTreat && d.status === 'OPEN' && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => act(d.id, 'take')}
                          >
                            Prendre en charge
                          </Button>
                        )}
                        {canTreat && instructing && (
                          <Button
                            size="sm"
                            disabled={busy}
                            onClick={() =>
                              setForm({ id: d.id, amount: '', comment: '' })
                            }
                          >
                            Proposer un ajustement
                          </Button>
                        )}
                        {canTreat && instructing && (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            onClick={() =>
                              act(d.id, 'discard', {
                                comment: 'Écart non fondé après vérification.',
                              })
                            }
                          >
                            Écarter
                          </Button>
                        )}
                        {canTreat &&
                          d.status !== 'RESOLVED' &&
                          d.status !== 'ESCALATED' && (
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={busy}
                              onClick={() => act(d.id, 'escalate', {})}
                            >
                              Escalader
                            </Button>
                          )}

                        {awaitingValidation && isSupervisor && !isOwnProposal && (
                          <>
                            <Button
                              size="sm"
                              disabled={busy}
                              onClick={() => act(d.id, 'validate')}
                            >
                              Valider l&apos;ajustement
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() =>
                                act(d.id, 'reject', {
                                  comment: 'Justification insuffisante.',
                                })
                              }
                            >
                              Refuser
                            </Button>
                          </>
                        )}
                        {awaitingValidation && isSupervisor && isOwnProposal && (
                          <span className="text-xs italic text-muted-foreground">
                            Vous avez proposé cet ajustement : un autre
                            superviseur doit le valider.
                          </span>
                        )}
                        {awaitingValidation && !isSupervisor && (
                          <span className="text-xs italic text-muted-foreground">
                            En attente de validation par un superviseur.
                          </span>
                        )}
                      </div>

                      {form?.id === d.id && (
                        <div className="mt-3 space-y-2 rounded-md border bg-muted/30 p-3 text-left">
                          <Input
                            placeholder="Montant de l'ajustement (FCFA, optionnel)"
                            value={form.amount}
                            onChange={(e) =>
                              setForm({ ...form, amount: e.target.value })
                            }
                          />
                          <Input
                            placeholder="Justification (obligatoire)"
                            value={form.comment}
                            onChange={(e) =>
                              setForm({ ...form, comment: e.target.value })
                            }
                          />
                          <div className="flex justify-end gap-2">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setForm(null)}
                            >
                              Annuler
                            </Button>
                            <Button
                              size="sm"
                              disabled={busy || form.comment.trim().length < 5}
                              onClick={() =>
                                act(d.id, 'propose', {
                                  ...(form.amount.trim()
                                    ? { amountGap: form.amount.trim() }
                                    : {}),
                                  comment: form.comment.trim(),
                                })
                              }
                            >
                              Envoyer en validation
                            </Button>
                          </div>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
              {!loading && items.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={6}
                    className="py-8 text-center text-sm text-muted-foreground"
                  >
                    Aucun écart pour ce filtre.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
          <PaginationBar
            page={page}
            pageSize={PAGE_SIZE}
            total={total}
            onChange={setPage}
            loading={loading}
          />
        </div>
      </CardContent>
    </Card>
  );
}
