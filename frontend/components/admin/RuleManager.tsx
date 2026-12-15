'use client';

import { toast } from '@/lib/toast';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { AlertRulesEditor } from './AlertRulesEditor';

const ALERTING_RULES_KEY = 'alerting.rules';
const ALERTING_NOTIFICATIONS_KEY = 'alerting.notifications';

interface Rule {
  id: string;
  key: string;
  value: unknown;
  description: string | null;
  updatedAt: string;
}

function RuleRow({ rule }: { rule: Rule }) {
  const router = useRouter();
  const [value, setValue] = useState(
    typeof rule.value === 'object'
      ? JSON.stringify(rule.value)
      : String(rule.value),
  );
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    // Tente un parse numérique/JSON, sinon garde la chaîne.
    let parsed: unknown = value;
    if (/^-?\d+(\.\d+)?$/.test(value.trim())) parsed = Number(value);
    else {
      try {
        parsed = JSON.parse(value);
      } catch {
        /* garde la chaîne */
      }
    }
    try {
      const res = await fetch(
        `/api/backend/admin/rules/${encodeURIComponent(rule.key)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ value: parsed }),
        },
      );
      if (!res.ok) throw new Error();
      toast.success(`Règle « ${rule.key} » enregistrée.`);
      router.refresh();
    } catch {
      toast.error(`Échec de l'enregistrement de « ${rule.key} ».`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <TableRow>
      <TableCell className="font-mono text-xs">{rule.key}</TableCell>
      <TableCell className="text-muted-foreground">{rule.description}</TableCell>
      <TableCell>
        <Input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="h-8 w-28 tabular-nums"
        />
      </TableCell>
      <TableCell className="text-right">
        <Button size="sm" variant="outline" onClick={save} disabled={busy}>
          <Save className="h-3.5 w-3.5" />
          Enregistrer
        </Button>
      </TableCell>
    </TableRow>
  );
}

export function RuleManager({ rules }: { rules: Rule[] }) {
  const alertingRules = rules.find((r) => r.key === ALERTING_RULES_KEY);
  const alertingNotifications = rules.find(
    (r) => r.key === ALERTING_NOTIFICATIONS_KEY,
  );
  // Les 2 clés connues du moteur d'alertes ont un formulaire dédié
  // (AlertRulesEditor) — les autres clés RuleConfig éventuelles restent en
  // JSON brut ci-dessous, comme avant.
  const otherRules = rules.filter(
    (r) => r.key !== ALERTING_RULES_KEY && r.key !== ALERTING_NOTIFICATIONS_KEY,
  );

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Règles & seuils</h2>
        <p className="text-sm text-muted-foreground">
          Paramétrage des règles métier.
        </p>
      </div>

      {(alertingRules || alertingNotifications) && (
        <AlertRulesEditor
          rulesValue={alertingRules?.value ?? []}
          notificationsValue={alertingNotifications?.value ?? { enabled: true, reminderHours: 24 }}
        />
      )}

      {otherRules.length > 0 && (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Clé</TableHead>
                <TableHead>Description</TableHead>
                <TableHead>Valeur</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {otherRules.map((r) => (
                <RuleRow key={r.id} rule={r} />
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
