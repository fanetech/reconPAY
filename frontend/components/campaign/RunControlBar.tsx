'use client';

import { toast } from '@/lib/toast';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Play, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { formatPercent } from '@/lib/format';

interface Stats {
  matched: number;
  discrepancy: number;
  loaded: number;
  openDiscrepancies: number;
}

const ALL = '__all__';

/**
 * Bandeau de lancement du rapprochement (mode + bouton) et ses 4 indicateurs.
 * Vit au-dessus des onglets Écarts détectés / Traitement des écarts /
 * Appariement manuel — communs aux trois, ils ne doivent pas être enfermés
 * dans le premier.
 */
export function RunControlBar({
  campaignId,
  onRunComplete,
}: {
  campaignId: string;
  /** Appelé après un run réussi, pour que l'onglet actif se rafraîchisse. */
  onRunComplete?: () => void;
}) {
  const router = useRouter();
  const [stats, setStats] = useState<Stats | null>(null);
  const [categories, setCategories] = useState<string[]>([]);
  const [category, setCategory] = useState<string>(ALL);
  const [busy, setBusy] = useState(false);

  const base = `/api/backend/campaigns/${campaignId}/match`;

  async function load() {
    const [s, c] = await Promise.all([
      fetch(`${base}/stats`, { cache: 'no-store' }).then((x) => (x.ok ? x.json() : null)),
      fetch(`${base}/categories`, { cache: 'no-store' }).then((x) => (x.ok ? x.json() : [])),
    ]);
    setStats(s);
    setCategories(c);
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignId]);

  async function run() {
    setBusy(true);
    try {
      const body =
        category === ALL
          ? { mode: 'GLOBAL' }
          : { mode: 'BATCH', scope: { category } };
      const res = await fetch(`${base}/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        toast.error(
          Array.isArray(d.message) ? d.message.join(' ') : d.message ?? 'Échec du rapprochement.',
        );
        return;
      }
      await load();
      onRunComplete?.();
      router.refresh();
      toast.success('Rapprochement terminé.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setBusy(false);
    }
  }

  // Taux basé sur l'état réel des lignes (robuste aux re-runs), pas le dernier run.
  const denom = (stats?.matched ?? 0) + (stats?.discrepancy ?? 0);
  const rate = denom > 0 ? formatPercent((stats?.matched ?? 0) / denom) : '—';

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-3">
              <span className="text-sm text-muted-foreground">Mode :</span>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger className="w-56">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>Global (tout le registre)</SelectItem>
                  {categories.map((c) => (
                    <SelectItem key={c} value={c}>
                      Canal : {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <p className="text-xs text-muted-foreground">
              Chaque lancement recalcule toute la campagne et n’apparie que les
              lignes du mode choisi.
            </p>
          </div>
          <Button onClick={run} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            Lancer le rapprochement
          </Button>
        </CardContent>
      </Card>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Taux de matching" value={rate} />
        <Stat label="Rapprochées" value={stats?.matched ?? '—'} />
        <Stat label="À traiter (LOADED)" value={stats?.loaded ?? '—'} />
        <Stat label="Écarts" value={stats?.openDiscrepancies ?? '—'} />
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <Card>
      <CardContent className="p-5">
        <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
        <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
      </CardContent>
    </Card>
  );
}
