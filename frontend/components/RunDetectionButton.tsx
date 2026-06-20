'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Radar, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function RunDetectionButton() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/backend/anomalies/run', { method: 'POST' });
      if (!res.ok) throw new Error('Échec de la détection');
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex items-center gap-3">
      {error && <span className="text-sm text-destructive">{error}</span>}
      <Button onClick={run} disabled={loading}>
        {loading ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Radar className="h-4 w-4" />
        )}
        {loading ? 'Détection…' : 'Lancer la détection'}
      </Button>
    </div>
  );
}
