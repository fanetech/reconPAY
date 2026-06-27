'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Brain, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

/**
 * Déclenche le réentraînement du modèle d'anomalies à partir des qualifications
 * (RG-12). Les faux positifs sont réinjectés comme « normaux ».
 */
export function RetrainButton() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function retrain() {
    setLoading(true);
    setMsg(null);
    try {
      const res = await fetch('/api/backend/anomalies/retrain', { method: 'POST' });
      const d = await res.json();
      if (!res.ok) throw new Error();
      setMsg(
        d.retrained
          ? `Modèle réentraîné (${d.falsePositivesUsed} faux positifs intégrés).`
          : 'Service IA indisponible.',
      );
      router.refresh();
    } catch {
      setMsg('Échec du réentraînement.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex items-center gap-3">
      {msg && <span className="text-sm text-muted-foreground">{msg}</span>}
      <Button variant="outline" onClick={retrain} disabled={loading}>
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Brain className="h-4 w-4" />}
        Réentraîner le modèle
      </Button>
    </div>
  );
}
