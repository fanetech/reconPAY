'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  UploadCloud,
  FileCheck2,
  Loader2,
  Play,
  AlertCircle,
  Download,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface IngestionReport {
  fileName: string;
  format: string;
  totalRows: number;
  inserted: number;
  skippedDuplicates: number;
  invalidRows: number;
  errors: Array<{ line: number; reason: string }>;
}

function UploadZone({
  kind,
  title,
  description,
}: {
  kind: 'transactions' | 'settlements';
  title: string;
  description: string;
}) {
  const [format, setFormat] = useState('bank');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<IngestionReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function upload() {
    if (!file) return;
    setBusy(true);
    setError(null);
    setReport(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('format', format);
      const res = await fetch(`/api/import/${kind}`, {
        method: 'POST',
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          Array.isArray(data.message) ? data.message.join(', ') : data.message ?? 'Échec',
        );
      }
      setReport(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
        <p className="text-sm text-muted-foreground">{description}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <Select value={format} onValueChange={setFormat}>
            <SelectTrigger className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="bank">Format banque</SelectItem>
              <SelectItem value="mobile_money">Format mobile money</SelectItem>
            </SelectContent>
          </Select>

          <label className="flex flex-1 cursor-pointer items-center gap-2 rounded-md border border-dashed px-3 py-2 text-sm hover:bg-accent">
            <UploadCloud className="h-4 w-4 text-muted-foreground" />
            <span className="truncate">
              {file ? file.name : 'Choisir un fichier CSV…'}
            </span>
            <input
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                setReport(null);
                setError(null);
              }}
            />
          </label>

          <Button onClick={upload} disabled={!file || busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
            Charger
          </Button>
        </div>

        {error && (
          <div className="flex items-center gap-2 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
            <AlertCircle className="h-4 w-4" /> {error}
          </div>
        )}

        {report && (
          <div className="rounded-md border bg-muted/30 p-3 text-sm">
            <div className="mb-2 flex items-center gap-2 font-medium">
              <FileCheck2 className="h-4 w-4 text-success" />
              {report.fileName} · {report.format}
            </div>
            <div className="flex flex-wrap gap-2">
              <Badge variant="success">{report.inserted} insérés</Badge>
              <Badge variant="muted">{report.skippedDuplicates} doublons ignorés</Badge>
              {report.invalidRows > 0 && (
                <Badge variant="warning">{report.invalidRows} lignes invalides</Badge>
              )}
              <Badge variant="secondary">{report.totalRows} lignes lues</Badge>
            </div>
            {report.errors.length > 0 && (
              <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">
                {report.errors.slice(0, 5).map((e, i) => (
                  <li key={i}>
                    ligne {e.line} : {e.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function ImportPanel() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function reconcile() {
    setBusy(true);
    try {
      await fetch('/api/reconciliation/run', { method: 'POST' });
      router.push('/reconciliation');
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  const SAMPLES: Array<{ file: string; label: string }> = [
    { file: 'transactions_banque.csv', label: 'Transactions (banque)' },
    { file: 'reglements_banque.csv', label: 'Règlements (banque)' },
    { file: 'transactions_mobile_money.csv', label: 'Transactions (mobile money)' },
    { file: 'reglements_mobile_money.csv', label: 'Règlements (mobile money)' },
  ];

  return (
    <div className="space-y-6">
      {/* Fichiers d'exemple à télécharger */}
      <Card className="bg-muted/30">
        <CardHeader>
          <CardTitle className="text-base">Fichiers d&apos;exemple</CardTitle>
          <p className="text-sm text-muted-foreground">
            Téléchargez ces modèles, puis rechargez-les ci-dessous pour tester la
            réconciliation.
          </p>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {SAMPLES.map((s) => (
            <Button key={s.file} variant="outline" size="sm" asChild>
              <a href={`/exemples/${s.file}`} download>
                <Download className="h-4 w-4" />
                {s.label}
              </a>
            </Button>
          ))}
        </CardContent>
      </Card>

      <UploadZone
        kind="transactions"
        title="1. Transactions internes"
        description="Le journal des opérations de paiement enregistrées par la plateforme."
      />
      <UploadZone
        kind="settlements"
        title="2. Règlements partenaires"
        description="Les fichiers de reversement reçus des banques / opérateurs mobile money."
      />

      <Card className="border-primary/30 bg-primary/5">
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div>
            <div className="font-medium">3. Lancer la réconciliation</div>
            <p className="text-sm text-muted-foreground">
              Rapproche transactions et règlements, calcule le taux de matching et
              identifie les écarts.
            </p>
          </div>
          <Button onClick={reconcile} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            Réconcilier
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
