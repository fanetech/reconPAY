'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Save, RotateCcw, Loader2, SlidersHorizontal, Braces } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

/** Forme des règles éditées (sous-ensemble typé + reste libre en JSON). */
interface Rules {
  strategy?: 'NORMALIZATION' | 'MANUAL';
  assist?: boolean;
  /** @deprecated ancien nom de `assist` (lu en secours). */
  aiAssist?: boolean;
  manualKeys?: { left?: string[]; right?: string[] };
  matchKeyFields?: string[];
  stripPrefixes?: string[];
  caseInsensitive?: boolean;
  amountTolerance?: { mode?: 'EXACT' | 'FIXED' | 'PERCENT'; value?: number };
  considerFees?: boolean;
  dateWindow?: { days?: number; businessDays?: boolean };
  cardinality?: 'ONE_TO_ONE' | 'ONE_TO_MANY' | 'MANY_TO_ONE';
  uniqueMatch?: boolean;
  detectDuplicates?: boolean;
  [key: string]: unknown;
}

/**
 * Éditeur des règles de réconciliation : deux modes synchronisés (formulaire
 * UI / JSON). Toute modification d'un mode se répercute sur l'autre car les
 * deux lisent/écrivent le même objet de règles. Modifiable à tout moment (ENF-15).
 */
export function RulesEditor({
  campaignId,
  rules,
}: {
  campaignId: string;
  rules: Record<string, unknown>;
}) {
  const router = useRouter();
  const initial = rules as Rules;
  const [data, setData] = useState<Rules>(initial);
  const [mode, setMode] = useState<'form' | 'json'>('form');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Met à jour l'objet de règles de façon immuable.
  function patch(next: Partial<Rules>) {
    setData((d) => ({ ...d, ...next }));
    setMsg(null);
  }

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/backend/campaigns/${campaignId}/rules`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rules: data }),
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
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base">Règles de réconciliation</CardTitle>
            <p className="text-sm text-muted-foreground">
              Pré-remplies selon le type de campagne, modifiables à tout moment.
              Lues par le moteur de rapprochement à chaque exécution.
            </p>
          </div>
          <div className="flex rounded-md border p-0.5">
            <ModeButton active={mode === 'form'} onClick={() => setMode('form')}>
              <SlidersHorizontal className="h-3.5 w-3.5" /> Formulaire
            </ModeButton>
            <ModeButton active={mode === 'json'} onClick={() => setMode('json')}>
              <Braces className="h-3.5 w-3.5" /> JSON
            </ModeButton>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        {mode === 'form' ? (
          <FormMode data={data} patch={patch} />
        ) : (
          <JsonMode data={data} onParsed={(d) => setData(d)} setMsg={setMsg} />
        )}

        <div className="flex items-center gap-2 border-t pt-4">
          <Button onClick={save} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            Enregistrer
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              setData(initial);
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

function ModeButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors ${
        active
          ? 'bg-primary text-primary-foreground'
          : 'text-muted-foreground hover:text-foreground'
      }`}
    >
      {children}
    </button>
  );
}

/* ------------------------------- Mode JSON ------------------------------- */

function JsonMode({
  data,
  onParsed,
  setMsg,
}: {
  data: Rules;
  onParsed: (d: Rules) => void;
  setMsg: (m: { ok: boolean; text: string } | null) => void;
}) {
  const [text, setText] = useState(JSON.stringify(data, null, 2));

  // À chaque frappe, on tente de parser : si valide, on propage à l'objet
  // (synchronisation immédiate avec le formulaire).
  function onChange(value: string) {
    setText(value);
    try {
      const parsed = JSON.parse(value) as Rules;
      onParsed(parsed);
      setMsg(null);
    } catch {
      setMsg({ ok: false, text: 'JSON invalide (non synchronisé tant qu’incorrect).' });
    }
  }

  return (
    <textarea
      value={text}
      onChange={(e) => onChange(e.target.value)}
      spellCheck={false}
      className="h-96 w-full rounded-md border border-input bg-background p-3 font-mono text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    />
  );
}

/* ----------------------------- Mode formulaire --------------------------- */

function FormMode({
  data,
  patch,
}: {
  data: Rules;
  patch: (next: Partial<Rules>) => void;
}) {
  const strategy = data.strategy ?? 'NORMALIZATION';
  const manualKeys = data.manualKeys ?? {};
  const amountTol = data.amountTolerance ?? { mode: 'EXACT', value: 0 };
  const dateWindow = data.dateWindow ?? { days: 2, businessDays: true };

  const csv = (arr?: string[]) => (arr ?? []).join(', ');
  const parseCsv = (s: string) =>
    s.split(',').map((x) => x.trim()).filter(Boolean);

  return (
    <div className="space-y-6">
      {/* Stratégie (choix exclusif) */}
      <section className="space-y-3">
        <h4 className="text-sm font-semibold">Stratégie de rapprochement</h4>
        <p className="text-xs text-muted-foreground">
          Une seule stratégie à la fois. Les suggestions par similarité
          proposent, au besoin, des appariements sur le résidu de la stratégie
          choisie (l’humain valide — RG-10).
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          <Radio
            label="Normalisation"
            hint="Rapprochement déterministe par clé normalisée (montant/date)."
            checked={strategy === 'NORMALIZATION'}
            onSelect={() => patch({ strategy: 'NORMALIZATION' })}
          />
          <Radio
            label="Appariement manuel"
            hint="Apparier à la main, clés définies par côté."
            checked={strategy === 'MANUAL'}
            onSelect={() => patch({ strategy: 'MANUAL' })}
          />
        </div>
        <Toggle
          label="Suggestions par similarité"
          hint={
            strategy === 'MANUAL'
              ? 'Pré-suggère des paires à confirmer.'
              : 'Suggère des appariements sur les écarts restants.'
          }
          checked={(data.assist ?? data.aiAssist) !== false}
          onChange={(v) => patch({ assist: v })}
        />
      </section>

      {/* Clés manuelles (stratégie MANUAL) */}
      {strategy === 'MANUAL' && (
        <section className="space-y-3 rounded-md border bg-muted/30 p-3">
          <h4 className="text-sm font-semibold">Clés d’appariement manuel</h4>
          <p className="text-xs text-muted-foreground">
            Champs servant de clé pour chaque côté (lorsque les noms diffèrent
            entre la gauche et la droite). Séparés par des virgules.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Côté gauche">
              <Input
                value={csv(manualKeys.left)}
                placeholder="externalRef"
                onChange={(e) =>
                  patch({
                    manualKeys: { ...manualKeys, left: parseCsv(e.target.value) },
                  })
                }
              />
            </Field>
            <Field label="Côté droit">
              <Input
                value={csv(manualKeys.right)}
                placeholder="externalRef"
                onChange={(e) =>
                  patch({
                    manualKeys: { ...manualKeys, right: parseCsv(e.target.value) },
                  })
                }
              />
            </Field>
          </div>
        </section>
      )}

      {/* Clé & normalisation */}
      <section className="space-y-3">
        <h4 className="text-sm font-semibold">Clé de rapprochement</h4>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Champs de clé (séparés par virgule)">
            <Input
              value={csv(data.matchKeyFields)}
              placeholder="externalRef"
              onChange={(e) => patch({ matchKeyFields: parseCsv(e.target.value) })}
            />
          </Field>
          <Field label="Préfixes à retirer (séparés par virgule)">
            <Input
              value={csv(data.stripPrefixes)}
              placeholder="STL-"
              onChange={(e) => patch({ stripPrefixes: parseCsv(e.target.value) })}
            />
          </Field>
        </div>
        <Toggle
          label="Insensible à la casse"
          hint="ABC = abc dans la clé."
          checked={data.caseInsensitive !== false}
          onChange={(v) => patch({ caseInsensitive: v })}
        />
      </section>

      {/* Tolérance montant */}
      <section className="space-y-3">
        <h4 className="text-sm font-semibold">Tolérance de montant</h4>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Mode">
            <Select
              value={amountTol.mode ?? 'EXACT'}
              onValueChange={(v) =>
                patch({
                  amountTolerance: {
                    ...amountTol,
                    mode: v as 'EXACT' | 'FIXED' | 'PERCENT',
                  },
                })
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="EXACT">Exact (identique)</SelectItem>
                <SelectItem value="FIXED">Fixe (± montant FCFA)</SelectItem>
                <SelectItem value="PERCENT">Pourcentage (± %)</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field label="Valeur (FCFA ou %)">
            <Input
              type="number"
              value={amountTol.value ?? 0}
              disabled={(amountTol.mode ?? 'EXACT') === 'EXACT'}
              onChange={(e) =>
                patch({
                  amountTolerance: {
                    ...amountTol,
                    value: Number(e.target.value) || 0,
                  },
                })
              }
            />
          </Field>
        </div>
        <Toggle
          label="Tenir compte des frais"
          hint="Une commission/frais connue n’est pas un écart (RG-02)."
          checked={data.considerFees !== false}
          onChange={(v) => patch({ considerFees: v })}
        />
      </section>

      {/* Fenêtre de date */}
      <section className="space-y-3">
        <h4 className="text-sm font-semibold">Fenêtre de date</h4>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Délai max (jours)">
            <Input
              type="number"
              value={dateWindow.days ?? 2}
              onChange={(e) =>
                patch({
                  dateWindow: { ...dateWindow, days: Number(e.target.value) || 0 },
                })
              }
            />
          </Field>
          <div className="flex items-end">
            <Toggle
              label="Jours ouvrés uniquement"
              hint="Ne compter que les jours ouvrés (RG-03)."
              checked={dateWindow.businessDays !== false}
              onChange={(v) =>
                patch({ dateWindow: { ...dateWindow, businessDays: v } })
              }
            />
          </div>
        </div>
      </section>

      {/* Cardinalité & unicité */}
      <section className="space-y-3">
        <h4 className="text-sm font-semibold">Cardinalité &amp; unicité</h4>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Cardinalité">
            <Select
              value={data.cardinality ?? 'ONE_TO_ONE'}
              onValueChange={(v) =>
                patch({
                  cardinality: v as 'ONE_TO_ONE' | 'ONE_TO_MANY' | 'MANY_TO_ONE',
                })
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ONE_TO_ONE">Un à un (1 ↔ 1)</SelectItem>
                <SelectItem value="ONE_TO_MANY">Un à plusieurs</SelectItem>
                <SelectItem value="MANY_TO_ONE">Plusieurs à un</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <div className="space-y-2">
            <Toggle
              label="Unicité du rapprochement"
              hint="Une ligne rapprochée n’est pas réutilisée (RG-05)."
              checked={data.uniqueMatch !== false}
              onChange={(v) => patch({ uniqueMatch: v })}
            />
            {data.detectDuplicates !== undefined && (
              <Toggle
                label="Détection de doublons"
                hint="Plusieurs lignes pour une même clé → doublon signalé."
                checked={data.detectDuplicates !== false}
                onChange={(v) => patch({ detectDuplicates: v })}
              />
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

/** Bouton radio (choix exclusif), sans dépendance externe. */
function Radio({
  label,
  hint,
  checked,
  onSelect,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onSelect}
      className={`flex w-full items-start gap-3 rounded-md border p-3 text-left transition-colors ${
        checked ? 'border-primary bg-primary/5' : 'hover:bg-muted/50'
      }`}
    >
      <span
        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${
          checked ? 'border-primary' : 'border-muted-foreground/40'
        }`}
      >
        {checked && <span className="h-2 w-2 rounded-full bg-primary" />}
      </span>
      <span className="space-y-0.5">
        <span className="block text-sm font-medium">{label}</span>
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </span>
    </button>
  );
}

/** Interrupteur (toggle) accessible, sans dépendance externe. */
function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-start gap-3 rounded-md border p-3 text-left transition-colors hover:bg-muted/50"
    >
      <span
        className={`mt-0.5 flex h-5 w-9 shrink-0 items-center rounded-full px-0.5 transition-colors ${
          checked ? 'bg-primary' : 'bg-muted-foreground/30'
        }`}
      >
        <span
          className={`h-4 w-4 rounded-full bg-background shadow transition-transform ${
            checked ? 'translate-x-4' : 'translate-x-0'
          }`}
        />
      </span>
      <span className="space-y-0.5">
        <span className="block text-sm font-medium">{label}</span>
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </span>
    </button>
  );
}

/** Aide : explication de chaque règle de réconciliation. */
function RulesHelp() {
  const items: Array<{ key: string; label: string; desc: string }> = [
    {
      key: 'strategy',
      label: 'Stratégie',
      desc: 'Choix exclusif : NORMALIZATION (rapprochement déterministe) ou MANUAL (appariement à la main).',
    },
    {
      key: 'assist',
      label: 'Suggestions par similarité',
      desc: 'Suggestions d’appariements (références proches + montants voisins) au besoin sur le résidu de la stratégie active. L’humain valide (RG-10).',
    },
    {
      key: 'manualKeys',
      label: 'Clés manuelles',
      desc: 'Champs de clé par côté (gauche/droite) pour l’appariement manuel quand les noms diffèrent.',
    },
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
        (sans toucher au code). Le moteur de rapprochement et les suggestions
        les lisent à chaque exécution.
      </p>
    </details>
  );
}
