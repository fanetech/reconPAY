'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, RefreshCw, Search, ShieldAlert, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PaginationBar } from '@/components/pagination-bar';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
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

interface EntryRef {
  externalRef: string;
  amount: string;
  valueDate: string;
  counterparty: string | null;
}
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
  left: EntryRef | null;
  right: EntryRef | null;
}

const ALL = '__all__';

/**
 * Seul FEES porte un véritable écart de montant : c'est le seul type que le
 * moteur de rapprochement calcule avec un `amountGap` non nul (deux
 * transactions retrouvées, montants différents — cf. `campaign-matcher.ts`).
 * Les autres types portent toujours `amountGap: null` à la détection :
 * TIMING est un décalage de date entre deux montants identiques,
 * MISSING_INTERNAL/MISSING_PARTNER n'ont pas de contrepartie à chiffrer,
 * DUPLICATE est un doublon de clé. Le champ montant n'a donc de sens que
 * pour FEES — l'afficher ailleurs suggérerait à tort qu'il y a un montant à
 * ajuster.
 */
const AMOUNT_ADJUSTABLE_TYPES = new Set(['FEES']);

/** Aide contextuelle par type, pour guider une justification exploitable. */
const JUSTIFICATION_PLACEHOLDER: Record<string, string> = {
  TIMING: 'Précisez le nombre de jours de dépassement et le motif du retard.',
  FEES: 'Précisez le barème de frais appliqué qui explique l’écart.',
  MISSING_INTERNAL: 'Précisez où se trouve la transaction interne correspondante, si retrouvée.',
  MISSING_PARTNER: 'Précisez si le partenaire a confirmé ou non cette opération.',
  DUPLICATE: 'Précisez quelle ligne est la doublure et pourquoi.',
  FORMAT: 'Précisez le champ ou le format en cause.',
  OTHER: 'Justification (obligatoire)',
};

/**
 * Âge d'un écart encore ouvert, en jours pleins depuis `updatedAt` — une
 * prise en charge (`take`) rafraîchit ce champ, donc l'âge reflète le temps
 * sans action, pas le temps depuis la détection. Seuils indicatifs (pas liés
 * à `discrepancy.escalation.afterHours` en base : ce badge est un repère
 * visuel rapide, l'escalade auto RG-09 reste la seule source de vérité pour
 * le déclenchement réel).
 */
function ageInDays(updatedAt: string): number {
  const ms = Date.now() - new Date(updatedAt).getTime();
  return Math.max(0, Math.floor(ms / 86_400_000));
}

function AgeBadge({ updatedAt }: { updatedAt: string }) {
  const days = ageInDays(updatedAt);
  const label = days === 0 ? "Aujourd'hui" : days === 1 ? '1 jour' : `${days} jours`;
  const tone =
    days >= 3
      ? 'border-destructive/40 bg-destructive/10 text-destructive'
      : days >= 1
        ? 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400'
        : 'border-muted-foreground/20 bg-muted text-muted-foreground';
  return (
    <span
      className={`inline-flex w-fit items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${tone}`}
    >
      Ouvert depuis {label}
    </span>
  );
}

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

  // Recherche d'une transaction précise parmi les écarts (référence, des
  // deux côtés) : « cette transaction est-elle en attente de traitement ? ».
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(PAGE_SIZE),
      });
      if (status !== ALL) params.set('status', status);
      if (search) params.set('ref', search);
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
  }, [campaignId, status, page, search]);

  useEffect(() => {
    void load();
  }, [load]);

  // Changer de filtre revient à la première page : la page 3 du filtre
  // précédent n'a plus de sens pour un nouveau filtre.
  useEffect(() => {
    setPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  // Débounce de la recherche : on évite une requête à chaque frappe.
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [searchInput]);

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
      <CardHeader className="space-y-3">
        <div className="flex flex-row flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle>Traitement des écarts</CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">
              Un ajustement financier est proposé par l&apos;instructeur puis
              validé par un superviseur, qui ne peut pas valider le sien.
            </p>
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
        <Tabs value={status} onValueChange={setStatus}>
          <TabsList className="flex-wrap">
            {STATUS_FILTERS.map((f) => (
              <TabsTrigger key={f.value} value={f.value}>
                {f.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        {/* Recherche d'une transaction précise parmi les écarts : « cette
            référence est-elle en attente de traitement ? ». Cherche des deux
            côtés (gauche/droite), indépendamment du filtre de statut. */}
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Rechercher une référence de transaction…"
            className="pl-8 pr-8"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => setSearchInput('')}
              className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
              aria-label="Effacer la recherche"
            >
              <X className="h-4 w-4" />
            </button>
          )}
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
                <TableHead>Transaction (gauche)</TableHead>
                <TableHead>Contrepartie (droite)</TableHead>
                <TableHead>Statut</TableHead>
                <TableHead className="text-right">Montant d&apos;écart</TableHead>
                <TableHead>Justification</TableHead>
                <TableHead>Mise à jour</TableHead>
                <TableHead>Ancienneté</TableHead>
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
                      {d.left ? (
                        <div className="leading-tight">
                          <div className="font-mono text-xs">{d.left.externalRef}</div>
                          <div className="text-xs tabular-nums text-muted-foreground">
                            {formatFcfa(d.left.amount)} · {formatDate(d.left.valueDate)}
                          </div>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {d.right ? (
                        <div className="leading-tight">
                          <div className="font-mono text-xs">{d.right.externalRef}</div>
                          <div className="text-xs tabular-nums text-muted-foreground">
                            {formatFcfa(d.right.amount)} · {formatDate(d.right.valueDate)}
                          </div>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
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
                    <TableCell className="whitespace-nowrap">
                      {d.status === 'OPEN' || d.status === 'IN_PROGRESS' ? (
                        <AgeBadge updatedAt={d.updatedAt} />
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="align-top">
                      <div className="flex w-48 flex-col items-stretch gap-1.5">
                        {/* Action principale : pleine largeur, une seule à la
                            fois selon l'étape (prise en charge → proposer,
                            ou validation d'un ajustement en attente). */}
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
                        {/* TIMING : la contrepartie existe et le montant
                            correspond, seule la date dépasse la fenêtre —
                            le moteur l'a déjà dit dans d.comment
                            (« Hors fenêtre: N jours »). Rien à saisir de
                            plus : un clic envoie directement ce motif comme
                            justification (RG-08 respecté sans redemander à
                            l'utilisateur une explication déjà connue). */}
                        {canTreat && instructing && d.type === 'TIMING' && (
                          <Button
                            size="sm"
                            disabled={busy}
                            onClick={() =>
                              act(d.id, 'propose', {
                                comment: d.comment ?? 'Délai hors fenêtre, sans incidence financière.',
                              })
                            }
                          >
                            Valider le délai
                          </Button>
                        )}
                        {canTreat && instructing && d.type !== 'TIMING' && (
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

                        {/* Actions secondaires : discrètes, alignées sur une
                            ligne, séparées de l'action principale par la
                            bordure plutôt que par du texte en gras. */}
                        {canTreat &&
                          (instructing ||
                            (d.status !== 'RESOLVED' && d.status !== 'ESCALATED')) && (
                            <div className="flex items-center gap-3 border-t pt-1.5 text-xs">
                              {instructing && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    act(d.id, 'discard', {
                                      comment: 'Écart non fondé après vérification.',
                                    })
                                  }
                                  className="text-muted-foreground underline-offset-2 hover:text-foreground hover:underline disabled:pointer-events-none disabled:opacity-50"
                                >
                                  Écarter
                                </button>
                              )}
                              {d.status !== 'RESOLVED' && d.status !== 'ESCALATED' && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => act(d.id, 'escalate', {})}
                                  className="text-muted-foreground underline-offset-2 hover:text-foreground hover:underline disabled:pointer-events-none disabled:opacity-50"
                                >
                                  Escalader
                                </button>
                              )}
                            </div>
                          )}
                      </div>

                      {form?.id === d.id && (
                        <div className="mt-3 space-y-2 rounded-md border bg-muted/30 p-3 text-left">
                          {/* Seul FEES porte un véritable écart de montant à
                              ajuster — TIMING, MISSING_*, DUPLICATE n'ont
                              jamais d'amountGap à la détection. */}
                          {AMOUNT_ADJUSTABLE_TYPES.has(d.type) && (
                            <Input
                              placeholder="Montant de l'ajustement (FCFA, optionnel)"
                              value={form.amount}
                              onChange={(e) =>
                                setForm({ ...form, amount: e.target.value })
                              }
                            />
                          )}
                          <Input
                            placeholder={JUSTIFICATION_PLACEHOLDER[d.type] ?? 'Justification (obligatoire)'}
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
                    colSpan={8}
                    className="py-8 text-center text-sm text-muted-foreground"
                  >
                    {search
                      ? `Aucun écart ne correspond à « ${search} ».`
                      : 'Aucun écart pour ce filtre.'}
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
