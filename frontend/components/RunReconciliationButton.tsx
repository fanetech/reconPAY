'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

export function RunReconciliationButton() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/reconciliation/run', { method: 'POST' });
      if (!res.ok) throw new Error('Échec de la réconciliation');
      // Rafraîchit les Server Components (session, stats, tableaux).
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur inconnue');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex items-center gap-3">
      <button
        onClick={run}
        disabled={loading}
        className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {loading ? 'Réconciliation en cours…' : 'Lancer la réconciliation'}
      </button>
      {error && <span className="text-sm text-red-400">{error}</span>}
    </div>
  );
}
