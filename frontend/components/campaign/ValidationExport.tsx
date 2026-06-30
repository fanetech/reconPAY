'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { CheckCircle2, Download, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

/** Workflow validation + export (type VALIDATION_EXPORT). */
export function ValidationExport({ campaignId }: { campaignId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ validated: number; toReview: number } | null>(null);

  async function validate() {
    setBusy(true);
    try {
      const res = await fetch(`/api/backend/campaigns/${campaignId}/match/validate`, {
        method: 'POST',
      });
      if (res.ok) {
        setResult(await res.json());
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="border-primary/30 bg-primary/5">
      <CardHeader>
        <CardTitle className="text-base">Validation &amp; export</CardTitle>
        <p className="text-sm text-muted-foreground">
          Valide les lignes éligibles (sous le seuil de montant et de risque) et
          exporte la liste validée. Les lignes à risque passent en revue manuelle.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={validate} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
            Lancer la validation
          </Button>
          <Button variant="outline" asChild>
            <a href={`/api/backend/campaigns/${campaignId}/match/export.csv`}>
              <Download className="h-4 w-4" /> Liste validée (CSV)
            </a>
          </Button>
          <Button variant="outline" asChild>
            <a href={`/api/backend/campaigns/${campaignId}/match/export.xlsx`}>
              <Download className="h-4 w-4" /> Liste validée (Excel)
            </a>
          </Button>
        </div>
        {result && (
          <p className="text-sm">
            <span className="text-success">{result.validated} validées</span> ·{' '}
            <span className="text-warning">{result.toReview} en revue</span>
          </p>
        )}
      </CardContent>
    </Card>
  );
}
