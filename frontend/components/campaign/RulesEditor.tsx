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

        <RulesHelp />
      </CardContent>
    </Card>
  );
}

/** Aide : explication de chaque règle de réconciliation. */
function RulesHelp() {
  const items: Array<{ key: string; label: string; desc: string }> = [
    {
      key: 'matchKeyFields',
      label: 'Clé de rapprochement',
      desc: "Champ(s) servant à associer une ligne de gauche à une ligne de droite (ex. la référence).",
    },
    {
      key: 'stripPrefixes',
      label: 'Préfixes à retirer',
      desc: 'Préfixes ôtés de la clé avant comparaison (ex. « STL- » pour que STL-0001 corresponde à 0001).',
    },
    {
      key: 'caseInsensitive',
      label: 'Insensible à la casse',
      desc: 'Ignore majuscules/minuscules dans la clé (ABC = abc).',
    },
    {
      key: 'amountTolerance',
      label: 'Tolérance de montant',
      desc: 'Écart de montant accepté : EXACT (identique), FIXED (± un montant), PERCENT (± un pourcentage).',
    },
    {
      key: 'considerFees',
      label: 'Tenir compte des frais',
      desc: "Compare le montant brut : une commission/frais connue n'est pas considérée comme un écart (RG-02).",
    },
    {
      key: 'dateWindow',
      label: 'Fenêtre de date',
      desc: 'Délai maximal entre les deux lignes (en jours). businessDays = on ne compte que les jours ouvrés. Au-delà → écart « Délai ».',
    },
    {
      key: 'cardinality',
      label: 'Cardinalité',
      desc: 'ONE_TO_ONE (1↔1), ONE_TO_MANY (un règlement groupe plusieurs transactions), MANY_TO_ONE.',
    },
    {
      key: 'uniqueMatch',
      label: 'Unicité',
      desc: 'Une ligne déjà rapprochée ne peut pas être réutilisée (RG-05).',
    },
    {
      key: 'detectDuplicates',
      label: 'Détection de doublons',
      desc: 'Plusieurs lignes pour la même clé → un appariement, les autres signalées comme doublon.',
    },
    {
      key: 'statusMapping',
      label: 'Correspondance de statuts',
      desc: '(Validation externe) statut interne attendu face au statut du système externe.',
    },
    {
      key: 'validation',
      label: 'Critères de validation',
      desc: '(Validation & export) seuil de montant, seuil de risque IA au-delà duquel une revue humaine est requise.',
    },
  ];

  return (
    <details className="rounded-md border bg-muted/30 p-3 text-sm">
      <summary className="cursor-pointer font-medium text-foreground">
        Que signifient ces règles ?
      </summary>
      <dl className="mt-3 space-y-2">
        {items.map((it) => (
          <div key={it.key} className="grid grid-cols-[10rem_1fr] gap-2">
            <dt className="font-mono text-xs text-muted-foreground">{it.key}</dt>
            <dd className="text-muted-foreground">
              <span className="font-medium text-foreground">{it.label}.</span>{' '}
              {it.desc}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-muted-foreground">
        Les règles sont propres à la campagne et modifiables à tout moment
        (sans toucher au code). L&apos;IA les lit pour cadrer ses suggestions.
      </p>
    </details>
  );
}
