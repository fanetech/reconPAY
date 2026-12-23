'use client';

import { toast } from '@/lib/toast';
import { useCallback, useEffect, useState } from 'react';
import { CircleSlash, Download, Hand, Loader2, RefreshCw, Search, X } from 'lucide-react';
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
import { ConfirmDialog, type ConfirmRequest } from '@/components/ui/confirm-dialog';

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
  assignedToName: string | null;
  resolvedBy: string | null;
  validatedBy: string | null;
  comment: string | null;
  refundMethod: string | null;
  refundAmount: string | null;
  refundReference: string | null;
  updatedAt: string;
  left: EntryRef | null;
  right: EntryRef | null;
}

const ALL = '__all__';
// Onglet virtuel : écarts résolus par un remboursement confirmé (filtre `refunded`).
const REFUNDED = '__refunded__';

/**
 * Seuls ces types ouvrent droit à un remboursement : le client a payé deux
 * fois (DUPLICATE) ou a été débité sans règlement du partenaire
 * (MISSING_PARTNER). Même liste côté serveur.
 */
const REFUND_TYPES = new Set(['DUPLICATE', 'MISSING_PARTNER']);

const REFUND_METHODS: Array<{ value: string; label: string }> = [
  { value: 'MOBILE_MONEY', label: 'Mobile money' },
  { value: 'BANK_TRANSFER', label: 'Virement bancaire' },
  { value: 'CASH', label: 'Espèces' },
  { value: 'CHEQUE', label: 'Chèque' },
  { value: 'OTHER', label: 'Autre' },
];
const refundMethodLabel = (m: string | null): string =>
  REFUND_METHODS.find((x) => x.value === m)?.label ?? m ?? '';

interface ProposeForm {
  id: string;
  amount: string;
  comment: string;
  refund: boolean;
  refundMethod: string;
  refundAmount: string;
  refundReference: string;
}

const ACTION_DONE: Record<string, string> = {
  take: 'Écart pris en charge.',
  propose: 'Proposition envoyée pour validation.',
  validate: 'Ajustement validé.',
  reject: 'Ajustement refusé.',
  discard: 'Écart écarté.',
  escalate: 'Écart escaladé à un superviseur.',
  reopen: 'Arbitrage repris.',
};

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

/** Ce que le superviseur voit d'abord : ce qui attend son arbitrage ou sa validation. */
const VALIDATION_QUEUE = ['TO_ADJUST', 'ESCALATED'];

const STATUS_FILTERS: Array<{ value: string; label: string }> = [
  { value: ALL, label: 'Tous les écarts' },
  { value: 'OPEN', label: 'Ouverts' },
  { value: 'IN_PROGRESS', label: 'En cours' },
  { value: 'TO_ADJUST', label: 'À valider' },
  { value: 'RESOLVED', label: 'Résolus' },
  { value: REFUNDED, label: 'Remboursés' },
  { value: 'DISCARDED', label: 'Écartés' },
  { value: 'ESCALATED', label: 'Escaladés' },
];

/**
 * Écarts éligibles à chaque action de lot — reflète exactement les mêmes
 * conditions que `DiscrepancyService.batchAction` côté serveur : la
 * sélection en lot ne doit jamais laisser croire qu'une ligne sera traitée
 * quand le serveur l'ignorerait (`skipped`). FEES (ajustement chiffré) n'a
 * volontairement pas d'entrée ici : ce geste reste toujours ligne par ligne
 * (RG-06/07).
 */
const BATCH_ELIGIBLE: Record<'take' | 'discard' | 'validate-timing', (d: Discrepancy) => boolean> = {
  take: (d) => d.status === 'OPEN',
  'validate-timing': (d) =>
    d.type === 'TIMING' && (d.status === 'OPEN' || d.status === 'IN_PROGRESS'),
  discard: (d) => d.status !== 'RESOLVED' && d.status !== 'DISCARDED',
};

/**
 * Miroir de `mayTreat` côté serveur : un écart escaladé attend un superviseur,
 * un écart en cours appartient à son attributaire (le superviseur garde la
 * main sur les deux).
 */
function mayTreat(d: Discrepancy, role: string, userId: string): boolean {
  if (role === 'SUPERVISOR') return true;
  if (d.status === 'ESCALATED') return false;
  return !(d.status === 'IN_PROGRESS' && d.assignedTo && d.assignedTo !== userId);
}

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
  initialCategory,
  initialPaymentMethod,
  refreshKey = 0,
}: {
  campaignId: string;
  role: Role;
  userId: string;
  /** Pré-filtre au montage — raccourci depuis l'alerte d'un canal. */
  initialCategory?: string;
  initialPaymentMethod?: string;
  /** Incrémenté après un rapprochement : le run recalcule tout le registre. */
  refreshKey?: number;
}) {
  const [items, setItems] = useState<Discrepancy[]>([]);
  const [status, setStatus] = useState(role === 'SUPERVISOR' ? 'TO_ADJUST' : ALL);
  const [showAll, setShowAll] = useState(role !== 'SUPERVISOR');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);
  const PAGE_SIZE = 30;
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);

  // Saisie du formulaire de proposition, par écart.
  const [form, setForm] = useState<ProposeForm | null>(null);
  // Suggestion FEES tirée des ajustements déjà résolus pour le même
  // partenaire (aide au remplissage, RG-10 : jamais appliquée seule).
  const [suggestion, setSuggestion] = useState<{
    comment: string;
    amountGap: string | null;
    occurrences: number;
  } | null>(null);

  // Recherche d'une transaction précise parmi les écarts (référence, des
  // deux côtés) : « cette transaction est-elle en attente de traitement ? ».
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');

  // Sélection pour l'action en lot (page courante uniquement — cohérent
  // avec la pagination, pas de sélection "toutes pages").
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [batchBusy, setBatchBusy] = useState(false);
  // Justification commune, saisie une fois avant de confirmer un écart en lot.
  const [batchDiscardNote, setBatchDiscardNote] = useState<string | null>(null);

  // Compteurs par statut pour les onglets — évite de devoir ouvrir chaque
  // filtre pour savoir où se trouve le travail en attente.
  const [counts, setCounts] = useState<Record<string, number>>({});
  const loadCounts = useCallback(async () => {
    const res = await fetch(`/api/backend/campaigns/${campaignId}/discrepancies/counts`, {
      cache: 'no-store',
    });
    if (res.ok) setCounts(await res.json());
  }, [campaignId]);

  // Regroupement par type (sur les écarts encore à traiter) : un incident
  // récurrent — 40 TIMING du même partenaire — se repère d'un coup d'œil et
  // se filtre en un clic, plutôt qu'en parcourant les pages une à une.
  const [typeCounts, setTypeCounts] = useState<Record<string, number>>({});
  const [typeFilter, setTypeFilter] = useState<string | null>(null);
  const loadTypeCounts = useCallback(async () => {
    const res = await fetch(
      `/api/backend/campaigns/${campaignId}/discrepancies/counts-by-type`,
      { cache: 'no-store' },
    );
    if (res.ok) setTypeCounts(await res.json());
  }, [campaignId]);

  // Filtre par canal (catégorie), pré-rempli depuis le raccourci d'une
  // alerte de canal — l'utilisateur peut l'effacer ensuite comme les autres.
  const [categoryFilter, setCategoryFilter] = useState<string | null>(
    initialCategory ?? null,
  );
  // Même principe pour le moyen de paiement (alerte de taux d'échec).
  const [paymentMethodFilter, setPaymentMethodFilter] = useState<string | null>(
    initialPaymentMethod ?? null,
  );

  // Mini tableau de bord : de quoi juger l'état de la file sans ouvrir
  // chaque onglet un par un.
  const [summary, setSummary] = useState<{
    open: number;
    avgAgeDays: number | null;
    staleToAdjust: number;
  } | null>(null);
  const loadSummary = useCallback(async () => {
    const res = await fetch(`/api/backend/campaigns/${campaignId}/discrepancies/summary`, {
      cache: 'no-store',
    });
    if (res.ok) setSummary(await res.json());
  }, [campaignId]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(PAGE_SIZE),
      });
      if (status === REFUNDED) params.set('refunded', 'true');
      else if (status !== ALL) params.set('status', status);
      if (search) params.set('ref', search);
      if (typeFilter) params.set('type', typeFilter);
      if (categoryFilter) params.set('category', categoryFilter);
      if (paymentMethodFilter) params.set('paymentMethod', paymentMethodFilter);
      const res = await fetch(
        `/api/backend/campaigns/${campaignId}/discrepancies?${params}`,
        { cache: 'no-store' },
      );
      if (res.ok) {
        const d = await res.json();
        setItems(d.items);
        setTotal(d.total);
        setSelected(new Set());
      }
    } finally {
      setLoading(false);
    }
  }, [campaignId, status, page, search, typeFilter, categoryFilter, paymentMethodFilter]);

  useEffect(() => {
    void load();
    void loadCounts();
    void loadTypeCounts();
    void loadSummary();
  }, [load, loadCounts, loadTypeCounts, loadSummary, refreshKey]);

  // Changer de type revient à la première page, comme pour le statut.
  useEffect(() => {
    setPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typeFilter]);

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
        toast.error(
          Array.isArray(d.message) ? d.message.join(' ') : d.message ?? 'Action refusée.',
        );
      } else {
        toast.success(ACTION_DONE[action] ?? 'Action effectuée.');
        setForm(null);
        setSuggestion(null);
        await load();
        await loadCounts();
        await loadTypeCounts();
        await loadSummary();
      }
    } finally {
      setBusyId(null);
    }
  }

  /**
   * Ouvre le formulaire de proposition et, pour un FEES, va chercher une
   * suggestion tirée des ajustements déjà résolus pour le même partenaire —
   * l'instructeur la voit avant de saisir, il ne la subit pas.
   */
  async function openProposeForm(d: Discrepancy) {
    setForm({
      id: d.id,
      amount: '',
      comment: '',
      refund: false,
      refundMethod: 'MOBILE_MONEY',
      // Le montant à rembourser est celui de la transaction concernée.
      refundAmount: (d.left?.amount ?? d.right?.amount ?? '').replace(/[^0-9]/g, ''),
      refundReference: '',
    });
    setSuggestion(null);
    if (d.type !== 'FEES') return;
    const res = await fetch(
      `/api/backend/campaigns/${campaignId}/discrepancies/${d.id}/suggest-adjustment`,
      { cache: 'no-store' },
    );
    if (res.ok) {
      const s = await res.json();
      if (s) setSuggestion(s);
    }
  }

  function applySuggestion() {
    if (!form || !suggestion) return;
    setForm({
      ...form,
      amount: suggestion.amountGap ?? form.amount,
      comment: suggestion.comment,
    });
  }

  function toggleSelected(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  /** Applique une même action mécanique à la sélection courante. */
  async function runBatch(
    action: 'take' | 'discard' | 'validate-timing',
    comment?: string,
  ): Promise<void> {
    const ids = items.filter(BATCH_ELIGIBLE[action]).filter((d) => selected.has(d.id)).map((d) => d.id);
    if (ids.length === 0) return;
    setBatchBusy(true);
    try {
      const res = await fetch(`/api/backend/campaigns/${campaignId}/discrepancies/batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, action, ...(comment ? { comment } : {}) }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        (d.updated > 0 ? toast.success : toast.info)(
          `${d.updated} écart(s) traité(s)` +
            (d.skipped > 0 ? `, ${d.skipped} ignoré(s) (statut incompatible).` : '.'),
        );
        setBatchDiscardNote(null);
      } else {
        toast.error(Array.isArray(d.message) ? d.message.join(' ') : d.message ?? 'Action refusée.');
      }
      await load();
      await loadCounts();
      await loadTypeCounts();
      await loadSummary();
    } finally {
      setBatchBusy(false);
    }
  }

  const canTreat = role === 'ANALYST' || role === 'SUPERVISOR';
  const isSupervisor = role === 'SUPERVISOR';

  const treatable = items.filter((d) => mayTreat(d, role, userId));
  const takeableIds = treatable.filter(BATCH_ELIGIBLE.take).map((d) => d.id);
  const timingIds = treatable.filter(BATCH_ELIGIBLE['validate-timing']).map((d) => d.id);
  const discardableIds = treatable.filter(BATCH_ELIGIBLE.discard).map((d) => d.id);
  const selectableIds = [...new Set([...takeableIds, ...timingIds, ...discardableIds])];
  const allSelected = selectableIds.length > 0 && selected.size === selectableIds.length;
  const selectedTake = [...selected].filter((id) => takeableIds.includes(id)).length;
  const selectedTiming = [...selected].filter((id) => timingIds.includes(id)).length;
  const selectedDiscard = [...selected].filter((id) => discardableIds.includes(id)).length;
  // FEES en instruction dans la sélection : c'est le cas concret où
  // l'utilisateur pourrait chercher une action de lot d'ajustement sans en
  // trouver — le rappel n'a de sens que là, pas pour un simple mélange de
  // statuts déjà couvert par Prendre en charge/Écarter.
  const selectedFeesInstructing = items.filter(
    (d) =>
      selected.has(d.id) &&
      d.type === 'FEES' &&
      (d.status === 'OPEN' || d.status === 'IN_PROGRESS'),
  ).length;

  // Export scopé au filtre courant de l'écran — reflète ce qui est
  // effectivement affiché (statut, type, canal, référence), pas toute la
  // campagne (cet export-là existe déjà sur « Écarts détectés »).
  const exportParams = new URLSearchParams();
  if (status === REFUNDED) exportParams.set('refunded', 'true');
  else if (status !== ALL) exportParams.set('status', status);
  if (typeFilter) exportParams.set('type', typeFilter);
  if (categoryFilter) exportParams.set('category', categoryFilter);
  if (paymentMethodFilter) exportParams.set('paymentMethod', paymentMethodFilter);
  if (search) exportParams.set('ref', search);
  const exportQuery = exportParams.toString() ? `?${exportParams}` : '';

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
          <div className="flex flex-wrap gap-2">
            {total > 0 && (
              <>
                <Button variant="outline" size="sm" asChild>
                  <a
                    href={`/api/backend/campaigns/${campaignId}/discrepancies/export.csv${exportQuery}`}
                  >
                    <Download className="h-4 w-4" /> CSV
                  </a>
                </Button>
                <Button variant="outline" size="sm" asChild>
                  <a
                    href={`/api/backend/campaigns/${campaignId}/discrepancies/export.xlsx${exportQuery}`}
                  >
                    <Download className="h-4 w-4" /> Excel
                  </a>
                </Button>
              </>
            )}
            <Button variant="outline" size="sm" onClick={load} disabled={loading}>
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              Actualiser
            </Button>
          </div>
        </div>
        <Tabs value={status} onValueChange={setStatus}>
          <TabsList className="flex-wrap">
            {STATUS_FILTERS.filter(
              (f) => showAll || VALIDATION_QUEUE.includes(f.value),
            ).map((f) => {
              // REFUNDED est un sous-ensemble de RESOLVED : l'exclure du total.
              const n = f.value === ALL
                ? Object.entries(counts)
                    .filter(([k]) => k !== 'REFUNDED')
                    .reduce((a, [, v]) => a + v, 0)
                : f.value === REFUNDED
                  ? (counts.REFUNDED ?? 0)
                  : (counts[f.value] ?? 0);
              return (
                <TabsTrigger key={f.value} value={f.value}>
                  {f.label}
                  {n > 0 && (
                    <span className="ml-1.5 rounded-full bg-muted-foreground/15 px-1.5 text-xs tabular-nums">
                      {n}
                    </span>
                  )}
                </TabsTrigger>
              );
            })}
          </TabsList>
        </Tabs>
        {role === 'SUPERVISOR' && (
          <button
            type="button"
            className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            onClick={() => {
              if (showAll && !VALIDATION_QUEUE.includes(status)) setStatus('TO_ADJUST');
              setShowAll((v) => !v);
              setPage(1);
            }}
          >
            {showAll
              ? 'Revenir à ma file de validation'
              : 'Tout afficher (ouverts, en cours, résolus…)'}
          </button>
        )}
        {/* Filtre par canal, actif quand on arrive depuis le raccourci d'une
            alerte de taux d'échec (moyen de paiement ou canal) — visible et effaçable
            comme n'importe quel autre filtre. */}
        {paymentMethodFilter && (
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-muted-foreground">Moyen de paiement :</span>
            <span className="rounded-full border border-primary/30 bg-primary/5 px-2 py-0.5 font-medium text-primary">
              {paymentMethodFilter}
            </span>
            <button
              type="button"
              onClick={() => setPaymentMethodFilter(null)}
              className="text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            >
              Effacer
            </button>
          </div>
        )}
        {categoryFilter && (
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-muted-foreground">Canal :</span>
            <span className="rounded-full border border-primary/30 bg-primary/5 px-2 py-0.5 font-medium text-primary">
              {categoryFilter}
            </span>
            <button
              type="button"
              onClick={() => setCategoryFilter(null)}
              className="text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            >
              Effacer
            </button>
          </div>
        )}
        {/* Regroupement par type, sur les écarts encore à traiter : repère
            un incident récurrent (ex. beaucoup de TIMING du même partenaire)
            et filtre la liste dessus en un clic. */}
        {Object.keys(typeCounts).length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-muted-foreground">Par type (à traiter) :</span>
            {Object.entries(typeCounts)
              .sort((a, b) => b[1] - a[1])
              .map(([t, n]) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTypeFilter(typeFilter === t ? null : t)}
                  className={`rounded-full border px-2 py-0.5 text-xs transition-colors ${
                    typeFilter === t
                      ? 'border-primary bg-primary/10 font-medium text-primary'
                      : 'border-muted-foreground/20 text-muted-foreground hover:border-muted-foreground/40'
                  }`}
                >
                  <DiscrepancyTypeBadge type={t} /> <span className="tabular-nums">{n}</span>
                </button>
              ))}
            {typeFilter && (
              <button
                type="button"
                onClick={() => setTypeFilter(null)}
                className="text-xs text-muted-foreground underline-offset-2 hover:underline"
              >
                Effacer
              </button>
            )}
          </div>
        )}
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
        {/* Mini tableau de bord : juger l'état de la file sans ouvrir
            chaque onglet un par un. */}
        {summary && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="rounded-lg border p-3">
              <div className="text-xs text-muted-foreground">Écarts à traiter</div>
              <div className="text-2xl font-semibold tabular-nums">{summary.open}</div>
            </div>
            <div className="rounded-lg border p-3">
              <div className="text-xs text-muted-foreground">Âge moyen</div>
              <div className="text-2xl font-semibold tabular-nums">
                {summary.avgAgeDays === null ? '—' : `${summary.avgAgeDays} j`}
              </div>
            </div>
            <div className="rounded-lg border p-3">
              <div className="text-xs text-muted-foreground">
                Ajustements en attente &gt; 7 j
              </div>
              <div
                className={`text-2xl font-semibold tabular-nums ${
                  summary.staleToAdjust > 0 ? 'text-amber-600 dark:text-amber-400' : ''
                }`}
              >
                {summary.staleToAdjust}
              </div>
            </div>
          </div>
        )}

        {canTreat && selectableIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-primary/20 bg-muted px-4 py-3">
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 cursor-pointer accent-primary"
                checked={allSelected}
                onChange={() =>
                  setSelected(allSelected ? new Set() : new Set(selectableIds))
                }
              />
              Tout sélectionner (page courante)
            </label>

            {selected.size > 0 && (
              <>
                <span className="text-sm font-medium">{selected.size} sélectionné(s)</span>
                <div className="flex flex-wrap gap-2">
                  {selectedTake > 0 && (
                    <Button
                      size="sm"
                      disabled={batchBusy}
                      className="bg-blue-600 text-white hover:bg-blue-700"
                      onClick={() => runBatch('take')}
                    >
                      {batchBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Hand className="h-3.5 w-3.5" />
                      )}
                      Prendre en charge ({selectedTake})
                    </Button>
                  )}
                  {selectedTiming > 0 && (
                    <Button
                      size="sm"
                      disabled={batchBusy}
                      className="bg-emerald-600 text-white hover:bg-emerald-700"
                      onClick={() => runBatch('validate-timing')}
                    >
                      Valider le délai ({selectedTiming})
                    </Button>
                  )}
                  {selectedDiscard > 0 && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={batchBusy}
                      className="border-destructive/40 text-destructive hover:bg-destructive/10"
                      onClick={() => setBatchDiscardNote(batchDiscardNote ?? '')}
                    >
                      <CircleSlash className="h-3.5 w-3.5" />
                      Écarter ({selectedDiscard})
                    </Button>
                  )}
                </div>
              </>
            )}

            {/* Rappel : un ajustement financier chiffré (FEES) ne se propose
                jamais en lot, même sélectionné — RG-06/07 exigent un
                chiffrage et une validation propres à chaque ligne. Affiché
                seulement quand la sélection contient un FEES en instruction,
                le cas concret où l'utilisateur pourrait chercher cette
                action de lot sans la trouver. */}
            {selectedFeesInstructing > 0 && (
                <p className="w-full text-xs italic text-muted-foreground">
                  {selectedFeesInstructing} écart(s) de type Frais dans la
                  sélection : un ajustement financier chiffré se propose
                  ligne par ligne, jamais en lot (RG-06/07).
                </p>
              )}

            {batchDiscardNote !== null && selectedDiscard > 0 && (
              <div className="w-full space-y-2 border-t pt-3">
                <p className="text-sm">
                  Écarter {selectedDiscard} écart(s) comme non fondés, avec une
                  justification commune :
                </p>
                <Input
                  value={batchDiscardNote}
                  onChange={(e) => setBatchDiscardNote(e.target.value)}
                  placeholder="Justification (5 caractères minimum)…"
                />
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setBatchDiscardNote(null)}>
                    Annuler
                  </Button>
                  <Button
                    size="sm"
                    disabled={batchBusy || batchDiscardNote.trim().length < 5}
                    onClick={() => runBatch('discard', batchDiscardNote.trim())}
                  >
                    Confirmer
                  </Button>
                </div>
              </div>
            )}

          </div>
        )}

        <div className="rounded-lg border">
          <Table className="[&_td]:px-2 [&_th]:px-2">
            <TableHeader>
              <TableRow>
                {canTreat && <TableHead className="w-8" />}
                <TableHead>Type</TableHead>
                <TableHead>Transaction (gauche)</TableHead>
                <TableHead>Contrepartie (droite)</TableHead>
                <TableHead>Statut</TableHead>
                <TableHead className="text-right">Montant d&apos;écart</TableHead>
                <TableHead>Justification</TableHead>
                <TableHead>Mise à jour</TableHead>
                <TableHead className="w-48">Actions</TableHead>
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
                // Écart en cours attribué à quelqu'un d'autre : lecture seule.
                const lockedByOther =
                  canTreat &&
                  d.status === 'IN_PROGRESS' &&
                  !mayTreat(d, role, userId);
                const canAct = canTreat && mayTreat(d, role, userId);

                const selectable = selectableIds.includes(d.id);
                const ref = d.left?.externalRef ?? d.right?.externalRef ?? '—';

                return (
                  <TableRow key={d.id}>
                    {canTreat && (
                      <TableCell>
                        {selectable && (
                          <input
                            type="checkbox"
                            className="h-4 w-4 cursor-pointer accent-primary"
                            checked={selected.has(d.id)}
                            onChange={() => toggleSelected(d.id)}
                            aria-label="Sélectionner cet écart"
                          />
                        )}
                      </TableCell>
                    )}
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
                        <span className="text-xs text-muted-foreground/40">—</span>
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
                        <span className="text-xs text-muted-foreground/40">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <DiscrepancyStatusBadge status={d.status} />
                      {d.refundMethod && (
                        <div
                          className={`mt-1 inline-flex w-fit flex-col rounded-md border px-2 py-1 text-[11px] leading-tight ${
                            d.status === 'RESOLVED'
                              ? 'border-success/40 bg-success/10 text-success'
                              : 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          <span className="font-medium">
                            {d.status === 'RESOLVED' ? 'Remboursé' : 'Remboursement à valider'}
                          </span>
                          <span className="tabular-nums">
                            {formatFcfa(d.refundAmount)} · {refundMethodLabel(d.refundMethod)}
                          </span>
                          {d.refundReference && (
                            <span className="font-mono">{d.refundReference}</span>
                          )}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {d.amountGap ? (
                        formatFcfa(d.amountGap)
                      ) : (
                        <span className="text-muted-foreground/40">—</span>
                      )}
                    </TableCell>
                    <TableCell className="max-w-[220px] text-xs text-muted-foreground">
                      {d.comment ?? <span className="text-muted-foreground/40">—</span>}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <div className="text-xs tabular-nums text-muted-foreground">
                        {formatDate(d.updatedAt)}
                      </div>
                      {(d.status === 'OPEN' || d.status === 'IN_PROGRESS') && (
                        <div className="mt-1">
                          <AgeBadge updatedAt={d.updatedAt} />
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="align-top">
                      <div className="flex w-48 flex-col items-stretch gap-1.5">
                        {/* Action principale : pleine largeur, une seule à la
                            fois selon l'étape (prise en charge → proposer,
                            ou validation d'un ajustement en attente). */}
                        {canAct && d.status === 'OPEN' && (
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
                        {isSupervisor && d.status === 'ESCALATED' && (
                          <Button
                            size="sm"
                            disabled={busy}
                            onClick={() => act(d.id, 'reopen')}
                          >
                            Reprendre l&apos;arbitrage
                          </Button>
                        )}
                        {lockedByOther && (
                          <span className="text-xs italic text-muted-foreground">
                            Pris en charge par {d.assignedToName ?? 'un autre utilisateur'}.
                          </span>
                        )}
                        {!isSupervisor && d.status === 'ESCALATED' && (
                          <span className="text-xs italic text-muted-foreground">
                            En attente d&apos;arbitrage par un superviseur.
                          </span>
                        )}
                        {canAct && instructing && d.type === 'TIMING' && (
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
                        {canAct && instructing && d.type !== 'TIMING' && (
                          <Button
                            size="sm"
                            disabled={busy}
                            className="h-auto whitespace-normal py-1.5 text-center leading-tight"
                            onClick={() => openProposeForm(d)}
                          >
                            Proposer un ajustement
                          </Button>
                        )}
                        {awaitingValidation && isSupervisor && !isOwnProposal && (
                          <>
                            <Button
                              size="sm"
                              disabled={busy}
                              onClick={() =>
                                setConfirmRequest({
                                  title: d.refundMethod
                                    ? 'Valider le remboursement ?'
                                    : 'Valider l’ajustement ?',
                                  description:
                                    `Écart sur ${ref}` +
                                    (d.refundMethod
                                      ? ` : remboursement de ${formatFcfa(d.refundAmount)} (${refundMethodLabel(d.refundMethod)}) déclaré comme effectué`
                                      : d.amountGap
                                        ? ` (${formatFcfa(d.amountGap)})`
                                        : '') +
                                    '. Il passera à « Résolu » et ne pourra plus être modifié.',
                                  confirmLabel: 'Valider',
                                  onConfirm: () => act(d.id, 'validate'),
                                })
                              }
                            >
                              {d.refundMethod ? 'Valider le remboursement' : 'Valider l\u2019ajustement'}
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() =>
                                setConfirmRequest({
                                  title: 'Refuser l’ajustement ?',
                                  description: `La proposition sur ${ref} sera refusée avec le motif « Justification insuffisante ».`,
                                  confirmLabel: 'Refuser',
                                  destructive: true,
                                  onConfirm: () =>
                                    act(d.id, 'reject', {
                                      comment: 'Justification insuffisante.',
                                    }),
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
                        {canAct &&
                          (instructing ||
                            (d.status !== 'RESOLVED' && d.status !== 'ESCALATED')) && (
                            <div className="flex items-center gap-3 border-t pt-1.5 text-xs">
                              {instructing && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    setConfirmRequest({
                                      title: 'Écarter cet écart ?',
                                      description: `L’écart sur ${ref} sera classé comme non fondé après vérification.`,
                                      confirmLabel: 'Écarter',
                                      destructive: true,
                                      onConfirm: () =>
                                        act(d.id, 'discard', {
                                          comment: 'Écart non fondé après vérification.',
                                        }),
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
                          {/* Suggestion tirée des ajustements FEES déjà
                              résolus pour le même partenaire — aide au
                              remplissage, jamais appliquée seule (RG-10) :
                              l'instructeur choisit de l'utiliser ou non. */}
                          {suggestion && (
                            <div className="flex flex-wrap items-center gap-2 rounded-md border border-primary/30 bg-primary/5 px-2.5 py-2 text-xs">
                              <span>
                                Suggestion ({suggestion.occurrences} cas similaire(s) déjà
                                résolu(s) pour ce partenaire)
                                {suggestion.amountGap
                                  ? ` : ${formatFcfa(suggestion.amountGap)} — `
                                  : ' : '}
                                <span className="italic text-muted-foreground">
                                  « {suggestion.comment} »
                                </span>
                              </span>
                              <Button size="sm" variant="outline" onClick={applySuggestion}>
                                Utiliser la suggestion
                              </Button>
                            </div>
                          )}
                          {REFUND_TYPES.has(d.type) && (
                            <div className="space-y-2 rounded-md border bg-background p-2.5">
                              <div className="flex flex-wrap gap-1.5">
                                {[
                                  { v: false, label: 'Justification seule' },
                                  { v: true, label: 'Rembourser le client' },
                                ].map((o) => (
                                  <button
                                    key={String(o.v)}
                                    type="button"
                                    onClick={() => setForm({ ...form, refund: o.v })}
                                    className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                                      form.refund === o.v
                                        ? 'border-primary bg-primary text-primary-foreground'
                                        : 'text-muted-foreground hover:bg-muted'
                                    }`}
                                  >
                                    {o.label}
                                  </button>
                                ))}
                              </div>
                              {form.refund && (
                                <div className="space-y-2">
                                  <p className="text-xs text-muted-foreground">
                                    Indiquez le remboursement déjà effectué : la plateforme
                                    n&apos;émet aucun paiement, elle le consigne pour validation.
                                  </p>
                                  <div className="flex flex-wrap gap-1.5">
                                    {REFUND_METHODS.map((m) => (
                                      <button
                                        key={m.value}
                                        type="button"
                                        onClick={() => setForm({ ...form, refundMethod: m.value })}
                                        className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${
                                          form.refundMethod === m.value
                                            ? 'border-primary bg-primary/10 font-medium text-primary'
                                            : 'text-muted-foreground hover:bg-muted'
                                        }`}
                                      >
                                        {m.label}
                                      </button>
                                    ))}
                                  </div>
                                  <div className="grid gap-2 sm:grid-cols-2">
                                    <Input
                                      inputMode="numeric"
                                      placeholder="Montant remboursé (FCFA)"
                                      value={form.refundAmount}
                                      onChange={(e) =>
                                        setForm({
                                          ...form,
                                          refundAmount: e.target.value.replace(/[^0-9]/g, ''),
                                        })
                                      }
                                    />
                                    <Input
                                      placeholder="Référence du remboursement (optionnel)"
                                      value={form.refundReference}
                                      onChange={(e) =>
                                        setForm({ ...form, refundReference: e.target.value })
                                      }
                                    />
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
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
                              onClick={() => {
                                setForm(null);
                                setSuggestion(null);
                              }}
                            >
                              Annuler
                            </Button>
                            <Button
                              size="sm"
                              disabled={
                                busy ||
                                form.comment.trim().length < 5 ||
                                (form.refund && !/^[1-9]\d*$/.test(form.refundAmount))
                              }
                              onClick={() =>
                                act(d.id, 'propose', {
                                  ...(form.amount.trim()
                                    ? { amountGap: form.amount.trim() }
                                    : {}),
                                  ...(REFUND_TYPES.has(d.type) && form.refund
                                    ? {
                                        refundMethod: form.refundMethod,
                                        refundAmount: form.refundAmount,
                                        ...(form.refundReference.trim()
                                          ? { refundReference: form.refundReference.trim() }
                                          : {}),
                                      }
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
                    colSpan={canTreat ? 8 : 7}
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
      <ConfirmDialog request={confirmRequest} onClose={() => setConfirmRequest(null)} />
    </Card>
  );
}
