'use client';

import { toast } from '@/lib/toast';
import { useCallback, useEffect, useState } from 'react';
import { Sparkles, Link2, Loader2, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { formatFcfa } from '@/lib/format';

interface Entry {
  id: string;
  externalRef: string;
  amount: string;
  counterparty: string | null;
}
interface Suggestion {
  left_id: string;
  right_id: string;
  score: number;
  reason: string;
  left?: Entry;
  right?: Entry;
}

export function ManualMatch({ campaignId }: { campaignId: string }) {
  const [left, setLeft] = useState<Entry[]>([]);
  const [right, setRight] = useState<Entry[]>([]);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [selLeft, setSelLeft] = useState('');
  const [selRight, setSelRight] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);

  const base = `/api/backend/campaigns/${campaignId}/match`;

  const loadUnmatched = useCallback(async () => {
    const res = await fetch(`${base}/unmatched`, { cache: 'no-store' });
    if (res.ok) {
      const d = await res.json();
      setLeft(d.left);
      setRight(d.right);
    }
  }, [base]);

  useEffect(() => {
    void loadUnmatched();
  }, [loadUnmatched]);

  async function loadSuggestions() {
    setLoadingSuggestions(true);
    try {
      const res = await fetch(`${base}/suggestions`, { cache: 'no-store' });
      if (res.ok) setSuggestions(await res.json());
    } finally {
      setLoadingSuggestions(false);
    }
  }

  async function match(leftId: string, rightId: string) {
    setBusy(true);
    try {
      const res = await fetch(`${base}/manual`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leftId, rightId }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        toast.error(
          Array.isArray(d.message) ? d.message.join(' ') : d.message ?? "Échec de l'appariement.",
        );
        return;
      }
      toast.success('Appariement manuel enregistré.');
      setSelLeft('');
      setSelRight('');
      setSuggestions((s) => s.filter((x) => x.left_id !== leftId && x.right_id !== rightId));
      await loadUnmatched();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Suggestions par similarité */}
      <Card className="border-primary/30 bg-primary/5">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Sparkles className="h-4 w-4 text-primary" /> Suggestions par similarité
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            Appariements probables (références proches + montants voisins) à
            confirmer. Le système propose, vous décidez.
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          <Button
            variant="secondary"
            size="sm"
            onClick={loadSuggestions}
            disabled={loadingSuggestions}
          >
            {loadingSuggestions ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            Générer les suggestions
          </Button>
          {suggestions.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aucune suggestion pour le moment.</p>
          ) : (
            <ul className="space-y-2">
              {suggestions.map((s) => (
                <li key={`${s.left_id}-${s.right_id}`} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-3 text-sm">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs">{s.left?.externalRef}</span>
                    <Link2 className="h-3.5 w-3.5 text-muted-foreground" />
                    <span className="font-mono text-xs">{s.right?.externalRef}</span>
                    <Badge variant={s.score >= 0.8 ? 'success' : 'warning'}>
                      {Math.round(s.score * 100)}%
                    </Badge>
                    <span className="text-xs text-muted-foreground">{s.reason}</span>
                  </div>
                  <Button size="sm" disabled={busy} onClick={() => match(s.left_id, s.right_id)}>
                    <Check className="h-3.5 w-3.5" /> Confirmer
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* Appariement manuel */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Appariement manuel</CardTitle>
          <p className="text-sm text-muted-foreground">
            Sélectionnez une ligne à gauche et sa contrepartie à droite.
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Select value={selLeft} onValueChange={setSelLeft}>
              <SelectTrigger>
                <SelectValue placeholder={`Gauche (${left.length})`} />
              </SelectTrigger>
              <SelectContent>
                {left.map((e) => (
                  <SelectItem key={e.id} value={e.id}>
                    {e.externalRef} · {formatFcfa(e.amount)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={selRight} onValueChange={setSelRight}>
              <SelectTrigger>
                <SelectValue placeholder={`Droite (${right.length})`} />
              </SelectTrigger>
              <SelectContent>
                {right.map((e) => (
                  <SelectItem key={e.id} value={e.id}>
                    {e.externalRef} · {formatFcfa(e.amount)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button
            disabled={!selLeft || !selRight || busy}
            onClick={() => match(selLeft, selRight)}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />}
            Apparier
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
