'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Check, X, ArrowUpCircle, Wrench } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { Role } from '@/lib/auth';

const TYPES = [
  'TIMING',
  'FEES',
  'MISSING_INTERNAL',
  'MISSING_PARTNER',
  'DUPLICATE',
  'FORMAT',
  'OTHER',
];

export function DiscrepancyActions({
  id,
  status,
  role,
}: {
  id: string;
  status: string;
  role: Role;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [type, setType] = useState('FEES');

  const canProcess = role === 'ANALYST' || role === 'SUPERVISOR';
  const canValidate = role === 'SUPERVISOR';

  async function call(path: string, body: unknown, method = 'PATCH') {
    setBusy(true);
    try {
      await fetch(`/api/backend/discrepancies/${id}/${path}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  if (!canProcess) {
    return <span className="text-xs text-muted-foreground">Lecture seule</span>;
  }

  if (status === 'TO_ADJUST' && canValidate) {
    return (
      <div className="flex gap-1.5">
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => call('validate', { approve: true }, 'POST')}
          className="text-success"
        >
          <Check className="h-3.5 w-3.5" /> Valider
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => call('validate', { approve: false }, 'POST')}
          className="text-destructive"
        >
          <X className="h-3.5 w-3.5" /> Rejeter
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Select value={type} onValueChange={setType}>
        <SelectTrigger className="h-8 w-32 text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {TYPES.map((t) => (
            <SelectItem key={t} value={t} className="text-xs">
              {t}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button size="sm" variant="secondary" disabled={busy} onClick={() => call('qualify', { type })}>
        Qualifier
      </Button>
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={() => call('resolve', { status: 'RESOLVED' })}
        className="text-success"
      >
        <Check className="h-3.5 w-3.5" /> Résoudre
      </Button>
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={() => call('resolve', { status: 'TO_ADJUST' })}
        className="text-warning"
      >
        <Wrench className="h-3.5 w-3.5" /> Ajustement
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={busy}
        onClick={() => call('escalate', {}, 'POST')}
      >
        <ArrowUpCircle className="h-3.5 w-3.5" /> Escalader
      </Button>
    </div>
  );
}
