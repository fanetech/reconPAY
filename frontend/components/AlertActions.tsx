'use client';

import { useState } from 'react';
import { ShieldAlert, ShieldX, Eye, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Role } from '@/lib/auth';

export function AlertActions({
  id,
  status,
  role,
  onChanged,
}: {
  id: string;
  status: string;
  role: Role;
  onChanged?: (status: string) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);

  if (role === 'ADMIN') {
    return <span className="text-xs text-muted-foreground">Lecture seule</span>;
  }

  // Déjà qualifiée → on affiche la décision prise, plus les boutons.
  if (status !== 'OPEN') {
    return null;
  }

  async function qualify(newStatus: string) {
    setBusy(newStatus);
    try {
      const res = await fetch(`/api/backend/anomalies/${id}/qualify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus }),
      });
      if (res.ok) onChanged?.(newStatus);
    } finally {
      setBusy(null);
    }
  }

  const ico = (s: string, fallback: React.ReactNode) =>
    busy === s ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : fallback;

  return (
    <div className="flex flex-wrap gap-1.5">
      <Button
        size="sm"
        variant="outline"
        disabled={busy !== null}
        onClick={() => qualify('CONFIRMED')}
        className="text-destructive"
      >
        {ico('CONFIRMED', <ShieldAlert className="h-3.5 w-3.5" />)} Confirmer
      </Button>
      <Button
        size="sm"
        variant="outline"
        disabled={busy !== null}
        onClick={() => qualify('FALSE_POSITIVE')}
      >
        {ico('FALSE_POSITIVE', <ShieldX className="h-3.5 w-3.5" />)} Faux positif
      </Button>
      <Button
        size="sm"
        variant="outline"
        disabled={busy !== null}
        onClick={() => qualify('WATCHING')}
        className="text-warning"
      >
        {ico('WATCHING', <Eye className="h-3.5 w-3.5" />)} Surveiller
      </Button>
    </div>
  );
}
