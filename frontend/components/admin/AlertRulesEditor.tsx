'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Save, Plus, Trash2, SlidersHorizontal, Braces } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

type AlertMetric =
  | 'autoMatchRate'
  | 'failureRateByCategory'
  | 'openDiscrepancies'
  | 'avgLatencyDays'
  | 'partnerOutstandingDays'
  | 'partnerOutstandingAmount';

type AlertOperator = 'GT' | 'GTE' | 'LT' | 'LTE' | 'EQ';
type AlertSeverity = 'INFO' | 'WARNING' | 'CRITICAL';
type Role = 'ANALYST' | 'SUPERVISOR' | 'ADMIN';

type ThresholdMode = 'FIXED' | 'ADAPTIVE';

interface AlertRule {
  metric: AlertMetric;
  operator: AlertOperator;
  threshold: number;
  severity: AlertSeverity;
  windowMinutes?: number;
  recipientRoles?: Role[];
  mode?: ThresholdMode;
  k?: number;
  minSamples?: number;
}

interface NotificationConfig {
  enabled: boolean;
  reminderHours: number;
}

const METRIC_LABEL: Record<AlertMetric, string> = {
  autoMatchRate: 'Taux de rapprochement auto',
  failureRateByCategory: "Taux d'échec par canal",
  openDiscrepancies: 'Écarts ouverts',
  avgLatencyDays: 'Latence moyenne (jours)',
  partnerOutstandingDays: 'Retard de versement partenaire (jours)',
  partnerOutstandingAmount: 'Montant non versé par un partenaire (FCFA)',
};

const OPERATOR_LABEL: Record<AlertOperator, string> = {
  GT: '>',
  GTE: '≥',
  LT: '<',
  LTE: '≤',
  EQ: '=',
};

const ROLE_LABEL: Record<Role, string> = {
  ANALYST: 'Analyste',
  SUPERVISOR: 'Superviseur',
  ADMIN: 'Administrateur',
};

const ALL_ROLES: Role[] = ['ANALYST', 'SUPERVISOR', 'ADMIN'];

const EMPTY_RULE: AlertRule = {
  metric: 'autoMatchRate',
  operator: 'LT',
  threshold: 0.8,
  severity: 'WARNING',
  recipientRoles: [],
};

/**
 * Éditeur dédié pour les règles d'alerte (RuleConfig `alerting.rules`) et la
 * config de notification (`alerting.notifications`) — remplace le champ
 * JSON brut générique pour ces deux clés connues. `recipientRoles` par
 * règle permet de choisir explicitement qui est notifié, indépendamment du
 * mapping par défaut selon la criticité (vide = suit ce mapping par défaut).
 */
export function AlertRulesEditor({
  rulesValue,
  notificationsValue,
}: {
  rulesValue: unknown;
  notificationsValue: unknown;
}) {
  const router = useRouter();
  const [rules, setRules] = useState<AlertRule[]>(
    Array.isArray(rulesValue) ? (rulesValue as AlertRule[]) : [],
  );
  const [mode, setMode] = useState<'form' | 'json'>('form');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const initialNotif = (notificationsValue as NotificationConfig) ?? {
    enabled: true,
    reminderHours: 24,
  };
  const [notif, setNotif] = useState<NotificationConfig>(initialNotif);
  const [notifBusy, setNotifBusy] = useState(false);
  const [notifMsg, setNotifMsg] = useState<string | null>(null);

  function patchRule(index: number, patch: Partial<AlertRule>) {
    setRules((r) => r.map((rule, i) => (i === index ? { ...rule, ...patch } : rule)));
  }

  function toggleRole(index: number, role: Role) {
    setRules((r) =>
      r.map((rule, i) => {
        if (i !== index) return rule;
        const current = rule.recipientRoles ?? [];
        const next = current.includes(role)
          ? current.filter((x) => x !== role)
          : [...current, role];
        return { ...rule, recipientRoles: next };
      }),
    );
  }

  function addRule() {
    setRules((r) => [...r, { ...EMPTY_RULE }]);
  }

  function removeRule(index: number) {
    setRules((r) => r.filter((_, i) => i !== index));
  }

  async function saveRules() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch('/api/backend/admin/rules/alerting.rules', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ value: rules }),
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

  async function saveNotif() {
    setNotifBusy(true);
    setNotifMsg(null);
    try {
      const res = await fetch('/api/backend/admin/rules/alerting.notifications', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ value: notif }),
      });
      if (!res.ok) throw new Error();
      setNotifMsg('Enregistré.');
      router.refresh();
    } catch {
      setNotifMsg("Échec de l'enregistrement.");
    } finally {
      setNotifBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-lg border p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold">Règles d&apos;alerte par seuils</h3>
            <p className="text-xs text-muted-foreground">
              Métrique, opérateur, seuil, criticité, et qui est notifié par
              email pour cette règle précise (vide = suit la criticité par
              défaut : WARNING → analystes/superviseurs, CRITICAL → + admin).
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

        {mode === 'form' ? (
          <div className="space-y-3">
            {rules.map((rule, i) => (
              <div key={i} className="space-y-2 rounded-md border p-3">
                <div className="grid gap-2 sm:grid-cols-4">
                  <Field label="Métrique">
                    <Select
                      value={rule.metric}
                      onValueChange={(v) => patchRule(i, { metric: v as AlertMetric })}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {Object.entries(METRIC_LABEL).map(([k, label]) => (
                          <SelectItem key={k} value={k}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label="Opérateur">
                    <Select
                      value={rule.operator}
                      onValueChange={(v) => patchRule(i, { operator: v as AlertOperator })}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {Object.entries(OPERATOR_LABEL).map(([k, label]) => (
                          <SelectItem key={k} value={k}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field
                    label={
                      (rule.mode ?? 'FIXED') === 'ADAPTIVE'
                        ? 'Seuil de repli'
                        : 'Seuil'
                    }
                  >
                    <Input
                      type="number"
                      step="any"
                      value={rule.threshold}
                      onChange={(e) =>
                        patchRule(i, { threshold: Number(e.target.value) || 0 })
                      }
                    />
                  </Field>
                  <Field label="Mode de seuil">
                    <Select
                      value={rule.mode ?? 'FIXED'}
                      onValueChange={(v) =>
                        patchRule(i, { mode: v as ThresholdMode })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="FIXED">Fixe (seuil saisi)</SelectItem>
                        <SelectItem value="ADAPTIVE">
                          Adaptatif (calibré sur l'historique)
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                  {(rule.mode ?? 'FIXED') === 'ADAPTIVE' && (
                    <>
                      <Field label="Sensibilité (k)">
                        <Input
                          type="number"
                          step="any"
                          placeholder="3"
                          value={rule.k ?? ''}
                          onChange={(e) =>
                            patchRule(i, {
                              k: e.target.value ? Number(e.target.value) : undefined,
                            })
                          }
                        />
                      </Field>
                      <Field label="Relevés minimum">
                        <Input
                          type="number"
                          placeholder="10"
                          value={rule.minSamples ?? ''}
                          onChange={(e) =>
                            patchRule(i, {
                              minSamples: e.target.value
                                ? Number(e.target.value)
                                : undefined,
                            })
                          }
                        />
                      </Field>
                    </>
                  )}
                  <Field label="Criticité">
                    <Select
                      value={rule.severity}
                      onValueChange={(v) => patchRule(i, { severity: v as AlertSeverity })}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="INFO">Information</SelectItem>
                        <SelectItem value="WARNING">Avertissement</SelectItem>
                        <SelectItem value="CRITICAL">Critique</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                </div>
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Destinataires (email)</Label>
                    <div className="flex flex-wrap gap-2">
                      {ALL_ROLES.map((role) => {
                        const checked = (rule.recipientRoles ?? []).includes(role);
                        return (
                          <button
                            key={role}
                            type="button"
                            onClick={() => toggleRole(i, role)}
                            className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                              checked
                                ? 'border-primary bg-primary/15 text-primary'
                                : 'text-muted-foreground hover:text-foreground'
                            }`}
                          >
                            {ROLE_LABEL[role]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  {(rule.mode ?? 'FIXED') === 'ADAPTIVE' && (
                    <p className="col-span-full rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                      Le seuil est recalculé à partir des relevés de cette
                      métrique : médiane ± k × écart absolu médian. Tant que
                      l&apos;historique compte moins de relevés que le minimum
                      requis, le seuil de repli ci-dessus s&apos;applique.
                    </p>
                  )}
                  <div className="flex items-end gap-2">
                    <Field label="Fenêtre (min, optionnel)">
                      <Input
                        type="number"
                        className="w-32"
                        value={rule.windowMinutes ?? ''}
                        onChange={(e) =>
                          patchRule(i, {
                            windowMinutes: e.target.value ? Number(e.target.value) : undefined,
                          })
                        }
                      />
                    </Field>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="text-destructive"
                      onClick={() => removeRule(i)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </div>
            ))}
            <Button type="button" size="sm" variant="outline" onClick={addRule}>
              <Plus className="h-3.5 w-3.5" /> Ajouter une règle
            </Button>
          </div>
        ) : (
          <textarea
            value={JSON.stringify(rules, null, 2)}
            onChange={(e) => {
              try {
                setRules(JSON.parse(e.target.value));
                setMsg(null);
              } catch {
                setMsg({ ok: false, text: 'JSON invalide (non synchronisé tant qu’incorrect).' });
              }
            }}
            spellCheck={false}
            className="h-72 w-full rounded-md border border-input bg-background p-3 font-mono text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        )}

        <div className="mt-3 flex items-center gap-2 border-t pt-3">
          <Button size="sm" onClick={saveRules} disabled={busy}>
            <Save className="h-3.5 w-3.5" /> Enregistrer les règles
          </Button>
          {msg && (
            <span className={`text-sm ${msg.ok ? 'text-success' : 'text-destructive'}`}>
              {msg.text}
            </span>
          )}
        </div>
      </div>

      <div className="rounded-lg border p-4">
        <h3 className="mb-1 text-sm font-semibold">Notifications email</h3>
        <p className="mb-3 text-xs text-muted-foreground">
          Rappel périodique tant qu'une alerte reste ouverte et non qualifiée.
        </p>
        <div className="flex flex-wrap items-end gap-4">
          <button
            type="button"
            role="switch"
            aria-checked={notif.enabled}
            onClick={() => setNotif((n) => ({ ...n, enabled: !n.enabled }))}
            className="flex items-center gap-2 text-sm"
          >
            <span
              className={`flex h-5 w-9 shrink-0 items-center rounded-full px-0.5 transition-colors ${
                notif.enabled ? 'bg-primary' : 'bg-muted-foreground/30'
              }`}
            >
              <span
                className={`h-4 w-4 rounded-full bg-background shadow transition-transform ${
                  notif.enabled ? 'translate-x-4' : 'translate-x-0'
                }`}
              />
            </span>
            Activer les notifications
          </button>
          <Field label="Délai de rappel (heures)">
            <Input
              type="number"
              className="w-32"
              value={notif.reminderHours}
              onChange={(e) =>
                setNotif((n) => ({ ...n, reminderHours: Number(e.target.value) || 24 }))
              }
            />
          </Field>
          <Button size="sm" variant="outline" onClick={saveNotif} disabled={notifBusy}>
            <Save className="h-3.5 w-3.5" /> Enregistrer
          </Button>
          {notifMsg && <span className="text-sm text-muted-foreground">{notifMsg}</span>}
        </div>
      </div>
    </div>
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

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}
