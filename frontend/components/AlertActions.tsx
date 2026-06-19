'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { Role } from '@/lib/auth';

export function AlertActions({ id, role }: { id: string; role: Role }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  // Qualifier : ANALYST/SUPERVISOR (§7). ADMIN en lecture seule.
  if (role === 'ADMIN') {
    return <span className="text-xs text-neutral-500">Lecture seule</span>;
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

  const btn =
    'rounded border px-2 py-1 text-xs transition hover:bg-neutral-800 disabled:opacity-40';

  return (
    <div className="flex flex-wrap gap-1">
      <button
        disabled={busy}
        onClick={() => qualify('CONFIRMED')}
        className={btn + ' border-red-700 text-red-400'}
      >
        Confirmer
      </button>
      <button
        disabled={busy}
        onClick={() => qualify('FALSE_POSITIVE')}
        className={btn + ' border-neutral-600 text-neutral-300'}
      >
        Faux positif
      </button>
      <button
        disabled={busy}
        onClick={() => qualify('WATCHING')}
        className={btn + ' border-amber-700 text-amber-400'}
      >
        Surveiller
      </button>
    </div>
  );
}
