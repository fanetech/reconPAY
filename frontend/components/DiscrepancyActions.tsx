'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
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

  const btn =
    'rounded border border-neutral-700 px-2 py-1 text-xs transition hover:bg-neutral-800 disabled:opacity-40';

  if (!canProcess) {
    return <span className="text-xs text-neutral-500">Lecture seule</span>;
  }

  return (
    <div className="flex flex-wrap items-center gap-1">
      {status === 'TO_ADJUST' && canValidate ? (
        <>
          <button
            disabled={busy}
            onClick={() => call('validate', { approve: true }, 'POST')}
            className={btn + ' border-green-700 text-green-400'}
          >
            Valider
          </button>
          <button
            disabled={busy}
            onClick={() => call('validate', { approve: false }, 'POST')}
            className={btn + ' border-red-700 text-red-400'}
          >
            Rejeter
          </button>
        </>
      ) : (
        <>
          <select
            value={type}
            onChange={(e) => setType(e.target.value)}
            className="rounded border border-neutral-700 bg-neutral-900 px-1 py-1 text-xs"
          >
            {TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <button
            disabled={busy}
            onClick={() => call('qualify', { type })}
            className={btn}
          >
            Qualifier
          </button>
          <button
            disabled={busy}
            onClick={() => call('resolve', { status: 'RESOLVED' })}
            className={btn + ' border-green-700 text-green-400'}
          >
            Résoudre
          </button>
          <button
            disabled={busy}
            onClick={() => call('resolve', { status: 'TO_ADJUST' })}
            className={btn + ' border-amber-700 text-amber-400'}
          >
            → Ajustement
          </button>
          <button
            disabled={busy}
            onClick={() => call('escalate', {}, 'POST')}
            className={btn}
          >
            Escalader
          </button>
        </>
      )}
    </div>
  );
}
