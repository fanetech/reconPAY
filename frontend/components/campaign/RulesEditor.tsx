'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Save, RotateCcw, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

/**
 * Éditeur des règles de réconciliation de la campagne. JSON éditable pour le
 * Lot 1 (un éditeur de formulaire viendra avec le moteur, Lot 3). Modifiable à
 * tout moment (ENF-15).
 */
export function RulesEditor({
  campaignId,
  rules,
}: {
  campaignId: string;
  rules: Record<string, unknown>;
}) {
  const router = useRouter();
  const initial = JSON.stringify(rules, null, 2);
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function save() {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      setMsg({ ok: false, text: 'JSON invalide.' });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/backend/campaigns/${campaignId}/rules`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rules: parsed }),
      });
      if (!res.ok) throw new Error();
      setMsg({ ok: true, text: 'Règles enregistrées.' });
      router.refresh();
    } catch {
      setMsg({ ok: false, text: "Échec de l'enregistrement." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Règles de réconciliation</CardTitle>
        <p className="text-sm text-muted-foreground">
          Pré-remplies selon le type de campagne, modifiables à tout moment.
          Lues par l’IA pour cadrer ses suggestions.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          spellCheck={false}
          className="h-80 w-full rounded-md border border-input bg-background p-3 font-mono text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <div className="flex items-center gap-2">
          <Button onClick={save} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            Enregistrer
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              setText(initial);
              setMsg(null);
            }}
          >
            <RotateCcw className="h-4 w-4" /> Réinitialiser
          </Button>
          {msg && (
            <span className={`text-sm ${msg.ok ? 'text-success' : 'text-destructive'}`}>
              {msg.text}
            </span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
