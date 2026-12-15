'use client';

import { toast } from '@/lib/toast';
import { useState } from 'react';
import {
  ShieldAlert,
  ShieldX,
  Eye,
  ArrowUpCircle,
  CheckCircle2,
  Loader2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, type ConfirmRequest } from '@/components/ui/confirm-dialog';
import type { Role } from '@/lib/auth';

/**
 * Actions de qualification/traitement d'une alerte, selon son statut :
 * OPEN → Confirmer / Faux positif / Surveiller
 * CONFIRMED, WATCHING → Escalader (vers superviseur, avec note)
 * ESCALATED → Résoudre (superviseur uniquement, sauf celui qui a escaladé)
 * RESOLVED, FALSE_POSITIVE → terminal (aucune action)
 */
const STATUS_DONE: Record<string, string> = {
  CONFIRMED: 'Alerte confirmée.',
  FALSE_POSITIVE: 'Alerte classée en faux positif.',
  WATCHING: 'Alerte mise sous surveillance.',
  ESCALATED: 'Alerte escaladée à un superviseur.',
  RESOLVED: 'Alerte résolue.',
};

export function AlertActions({
  id,
  status,
  role,
  escalatedBy,
  userId,
  onChanged,
}: {
  id: string;
  status: string;
  role: Role;
  /** Auteur de l'escalade, pour la séparation des tâches. */
  escalatedBy?: string | null;
  /** Utilisateur courant. */
  userId?: string;
  onChanged?: (status: string) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [showNote, setShowNote] = useState<null | 'escalate' | 'resolve'>(null);
  const [note, setNote] = useState('');
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);

  if (role === 'ADMIN') {
    return <span className="text-xs text-muted-foreground">Lecture seule</span>;
  }

  async function call(path: string, body: Record<string, unknown>, newStatus: string) {
    setBusy(newStatus);
    try {
      const res = await fetch(`/api/backend/alerts/${id}/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        onChanged?.(newStatus);
        setShowNote(null);
        setNote('');
        toast.success(STATUS_DONE[newStatus] ?? 'Alerte mise à jour.');
      } else {
        const d = await res.json().catch(() => ({}));
        toast.error(
          Array.isArray(d.message) ? d.message.join(' ') : d.message ?? 'Action refusée.',
        );
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setBusy(null);
    }
  }

  const ico = (s: string, fallback: React.ReactNode) =>
    busy === s ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : fallback;

  // Zone de saisie de note (escalade / résolution)
  if (showNote) {
    const isEscalate = showNote === 'escalate';
    return (
      <div className="space-y-2">
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={
            isEscalate
              ? "Note d'investigation (ex. à vérifier avec le partenaire)…"
              : 'Conclusion de l’investigation…'
          }
          className="h-16 w-full rounded-md border border-input bg-background p-2 text-sm"
        />
        <div className="flex gap-1.5">
          <Button
            size="sm"
            disabled={busy !== null}
            onClick={() =>
              isEscalate
                ? call('escalate', { note }, 'ESCALATED')
                : call('resolve', { note }, 'RESOLVED')
            }
          >
            {ico(isEscalate ? 'ESCALATED' : 'RESOLVED', null)}
            {isEscalate ? 'Confirmer l’escalade' : 'Confirmer la résolution'}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setShowNote(null)}>
            Annuler
          </Button>
        </div>
      </div>
    );
  }

  // OPEN : qualification initiale
  if (status === 'OPEN') {
    return (
      <div className="flex flex-wrap gap-1.5">
        <Button
          size="sm"
          variant="outline"
          disabled={busy !== null}
          onClick={() => call('qualify', { status: 'CONFIRMED' }, 'CONFIRMED')}
          className="text-destructive"
        >
          {ico('CONFIRMED', <ShieldAlert className="h-3.5 w-3.5" />)} Confirmer
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={busy !== null}
          onClick={() =>
            setConfirmRequest({
              title: 'Marquer comme faux positif ?',
              description:
                'L’alerte sera close et ne sera plus relancée pour cette cible.',
              confirmLabel: 'Faux positif',
              onConfirm: () =>
                call('qualify', { status: 'FALSE_POSITIVE' }, 'FALSE_POSITIVE'),
            })
          }
        >
          {ico('FALSE_POSITIVE', <ShieldX className="h-3.5 w-3.5" />)} Faux positif
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={busy !== null}
          onClick={() => call('qualify', { status: 'WATCHING' }, 'WATCHING')}
          className="text-warning"
        >
          {ico('WATCHING', <Eye className="h-3.5 w-3.5" />)} Surveiller
        </Button>
        <ConfirmDialog request={confirmRequest} onClose={() => setConfirmRequest(null)} />
      </div>
    );
  }

  // CONFIRMED / WATCHING : on peut escalader vers un superviseur
  if (status === 'CONFIRMED' || status === 'WATCHING') {
    return (
      <Button
        size="sm"
        variant="outline"
        className="text-warning"
        onClick={() => setShowNote('escalate')}
      >
        <ArrowUpCircle className="h-3.5 w-3.5" /> Escalader au superviseur
      </Button>
    );
  }

  // ESCALATED : seul un superviseur clôture — et jamais celui qui a escaladé.
  // La règle est affichée plutôt que de laisser buter sur un refus serveur.
  if (status === 'ESCALATED' && role === 'SUPERVISOR') {
    if (escalatedBy && userId && escalatedBy === userId) {
      return (
        <span className="text-xs italic text-muted-foreground">
          Vous avez escaladé cette alerte : un autre superviseur doit clôturer
          l&apos;investigation.
        </span>
      );
    }
    return (
      <Button
        size="sm"
        variant="outline"
        className="text-success"
        onClick={() => setShowNote('resolve')}
      >
        <CheckCircle2 className="h-3.5 w-3.5" /> Résoudre
      </Button>
    );
  }

  // Terminal (RESOLVED, FALSE_POSITIVE) ou ESCALATED côté analyste
  return null;
}
