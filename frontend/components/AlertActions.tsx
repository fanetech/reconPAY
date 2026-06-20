'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ShieldAlert, ShieldX, Eye } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Role } from '@/lib/auth';

export function AlertActions({ id, role }: { id: string; role: Role }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  if (role === 'ADMIN') {
    return <span className="text-xs text-muted-foreground">Lecture seule</span>;
  }

  async function qualify(status: string) {
    setBusy(true);
    try {
      await fetch(`/api/backend/anomalies/${id}/qualify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap gap-1.5">
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={() => qualify('CONFIRMED')}
        className="text-destructive"
      >
        <ShieldAlert className="h-3.5 w-3.5" /> Confirmer
      </Button>
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={() => qualify('FALSE_POSITIVE')}
      >
        <ShieldX className="h-3.5 w-3.5" /> Faux positif
      </Button>
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={() => qualify('WATCHING')}
        className="text-warning"
      >
        <Eye className="h-3.5 w-3.5" /> Surveiller
      </Button>
    </div>
  );
}
