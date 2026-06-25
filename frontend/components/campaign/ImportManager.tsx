'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  Plus,
  UploadCloud,
  FileCheck2,
  Loader2,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatDate, formatFcfa } from '@/lib/format';

interface Source {
  id: string;
  kind: string;
  side: 'LEFT' | 'RIGHT';
  label: string;
}

interface UploadResult {
  batchId: string;
  staged: number;
  totalRows: number;
  errorCount: number;
  errors: Array<{ line: number; reason: string }>;
}

interface Entry {
  id: string;
  externalRef: string;
  matchingKey: string;
  amount: string;
  valueDate: string;
  counterparty: string | null;
  category: string | null;
}

const SIDE_LABEL = { LEFT: 'Gauche (transactions)', RIGHT: 'Droite (règlements/paiements)' };

export function ImportManager({ campaignId }: { campaignId: string }) {
  const router = useRouter();
  const [sources, setSources] = useState<Source[]>([]);

  async function loadSources() {
    const res = await fetch(`/api/backend/campaigns/${campaignId}/sources`, {
      cache: 'no-store',
    });
    if (res.ok) setSources(await res.json());
  }

  useEffect(() => {
    void loadSources();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignId]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          Déclarez une source par côté, chargez le fichier, vérifiez l’aperçu,
          puis validez le chargement.
        </p>
        <AddSourceDialog campaignId={campaignId} onCreated={loadSources} />
      </div>

      {sources.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Aucune source. Ajoutez-en une (gauche puis droite).
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {sources.map((s) => (
            <SourceCard
              key={s.id}
              campaignId={campaignId}
              source={s}
              onChanged={() => router.refresh()}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function AddSourceDialog({
  campaignId,
  onCreated,
}: {
  campaignId: string;
  onCreated: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ label: '', kind: 'CSV', side: 'LEFT' });
  // Config SQL / API
  const [sql, setSql] = useState({ host: '', port: '5432', database: '', user: '', password: '', query: '' });
  const [api, setApi] = useState({ url: '', apiKeyHeader: '', apiKey: '', dataPath: '' });

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      let config: Record<string, unknown> = {};
      if (form.kind === 'SQL') config = { ...sql, port: Number(sql.port) || 5432 };
      if (form.kind === 'API') config = { ...api };
      const res = await fetch(`/api/backend/campaigns/${campaignId}/sources`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, config }),
      });
      if (res.ok) {
        setOpen(false);
        setForm({ label: '', kind: 'CSV', side: 'LEFT' });
        onCreated();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">
          <Plus className="h-4 w-4" /> Ajouter une source
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Nouvelle source de données</DialogTitle>
        </DialogHeader>
        <form onSubmit={create} className="space-y-4">
          <div className="space-y-1.5">
            <Label>Libellé</Label>
            <Input
              value={form.label}
              onChange={(e) => setForm({ ...form, label: e.target.value })}
              placeholder="Transactions TPE"
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Côté</Label>
              <Select value={form.side} onValueChange={(v) => setForm({ ...form, side: v })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="LEFT">Gauche (transactions)</SelectItem>
                  <SelectItem value="RIGHT">Droite (règlements)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Type de source</Label>
              <Select value={form.kind} onValueChange={(v) => setForm({ ...form, kind: v })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="CSV">CSV (fichier)</SelectItem>
                  <SelectItem value="EXCEL">Excel (fichier)</SelectItem>
                  <SelectItem value="SQL">Base SQL externe</SelectItem>
                  <SelectItem value="API">API externe</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {form.kind === 'SQL' && (
            <div className="space-y-2 rounded-md border p-3">
              <p className="text-xs text-muted-foreground">
                Connexion en lecture seule. Seules les requêtes SELECT sont autorisées.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <Input placeholder="Hôte" value={sql.host} onChange={(e) => setSql({ ...sql, host: e.target.value })} />
                <Input placeholder="Port" value={sql.port} onChange={(e) => setSql({ ...sql, port: e.target.value })} />
                <Input placeholder="Base" value={sql.database} onChange={(e) => setSql({ ...sql, database: e.target.value })} />
                <Input placeholder="Utilisateur" value={sql.user} onChange={(e) => setSql({ ...sql, user: e.target.value })} />
                <Input placeholder="Mot de passe" type="password" value={sql.password} onChange={(e) => setSql({ ...sql, password: e.target.value })} className="col-span-2" />
              </div>
              <textarea
                placeholder="SELECT ref, montant, date_valeur, ... FROM ..."
                value={sql.query}
                onChange={(e) => setSql({ ...sql, query: e.target.value })}
                className="h-20 w-full rounded-md border border-input bg-background p-2 font-mono text-xs"
              />
            </div>
          )}

          {form.kind === 'API' && (
            <div className="space-y-2 rounded-md border p-3">
              <Input placeholder="URL (https://…)" value={api.url} onChange={(e) => setApi({ ...api, url: e.target.value })} />
              <div className="grid grid-cols-2 gap-2">
                <Input placeholder="En-tête clé (ex. X-API-Key)" value={api.apiKeyHeader} onChange={(e) => setApi({ ...api, apiKeyHeader: e.target.value })} />
                <Input placeholder="Clé API" value={api.apiKey} onChange={(e) => setApi({ ...api, apiKey: e.target.value })} />
              </div>
              <Input placeholder="Chemin JSON vers le tableau (ex. data.items)" value={api.dataPath} onChange={(e) => setApi({ ...api, dataPath: e.target.value })} />
            </div>
          )}

          <Button type="submit" className="w-full" disabled={busy}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Créer
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SourceCard({
  campaignId,
  source,
  onChanged,
}: {
  campaignId: string;
  source: Source;
  onChanged: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [preview, setPreview] = useState<Entry[]>([]);
  const [committed, setCommitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload() {
    if (!file) return;
    setBusy(true);
    setError(null);
    setResult(null);
    setPreview([]);
    setCommitted(false);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch(
        `/api/backend/campaigns/${campaignId}/sources/${source.id}/upload`,
        { method: 'POST', body: fd },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.message ?? 'Échec');
      setResult(data);
      // charge l'aperçu
      const pv = await fetch(
        `/api/backend/campaigns/${campaignId}/batches/${data.batchId}/preview?limit=20`,
        { cache: 'no-store' },
      );
      if (pv.ok) setPreview((await pv.json()).entries);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setBusy(false);
    }
  }

  async function importConnector() {
    setBusy(true);
    setError(null);
    setResult(null);
    setPreview([]);
    setCommitted(false);
    try {
      const res = await fetch(
        `/api/backend/campaigns/${campaignId}/sources/${source.id}/import`,
        { method: 'POST' },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.message ?? 'Échec');
      setResult(data);
      const pv = await fetch(
        `/api/backend/campaigns/${campaignId}/batches/${data.batchId}/preview?limit=20`,
        { cache: 'no-store' },
      );
      if (pv.ok) setPreview((await pv.json()).entries);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setBusy(false);
    }
  }

  const isFile = source.kind === 'CSV' || source.kind === 'EXCEL';

  async function commit() {
    if (!result) return;
    setBusy(true);
    try {
      const res = await fetch(
        `/api/backend/campaigns/${campaignId}/batches/${result.batchId}/commit`,
        { method: 'POST' },
      );
      if (res.ok) {
        setCommitted(true);
        onChanged();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          {source.label}
          <Badge variant={source.side === 'LEFT' ? 'default' : 'secondary'}>
            {SIDE_LABEL[source.side]}
          </Badge>
          <Badge variant="muted">{source.kind}</Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {isFile ? (
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex flex-1 cursor-pointer items-center gap-2 rounded-md border border-dashed px-3 py-2 text-sm hover:bg-accent">
              <UploadCloud className="h-4 w-4 text-muted-foreground" />
              <span className="truncate">{file ? file.name : 'Choisir un fichier…'}</span>
              <input
                type="file"
                accept=".csv,.xlsx,.xls"
                className="hidden"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </label>
            <Button onClick={upload} disabled={!file || busy} variant="secondary">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
              Charger en attente
            </Button>
          </div>
        ) : (
          <div className="flex items-center gap-3">
            <span className="text-sm text-muted-foreground">
              Source {source.kind} configurée. Lancez l’import pour récupérer les données.
            </span>
            <Button onClick={importConnector} disabled={busy} variant="secondary">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
              Importer
            </Button>
          </div>
        )}

        {error && (
          <div className="flex items-center gap-2 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
            <AlertCircle className="h-4 w-4" /> {error}
          </div>
        )}

        {result && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <FileCheck2 className="h-4 w-4 text-success" />
              <Badge variant="success">{result.staged} en attente</Badge>
              {result.errorCount > 0 && (
                <Badge variant="warning">{result.errorCount} invalides</Badge>
              )}
              <Badge variant="muted">{result.totalRows} lignes lues</Badge>
            </div>

            {preview.length > 0 && (
              <div className="rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Référence</TableHead>
                      <TableHead>Clé norm.</TableHead>
                      <TableHead className="text-right">Montant</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Contrepartie</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {preview.map((e) => (
                      <TableRow key={e.id}>
                        <TableCell className="font-mono text-xs">{e.externalRef}</TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {e.matchingKey}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {formatFcfa(e.amount)}
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {formatDate(e.valueDate)}
                        </TableCell>
                        <TableCell>{e.counterparty ?? '—'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}

            {committed ? (
              <div className="flex items-center gap-2 text-sm text-success">
                <CheckCircle2 className="h-4 w-4" /> Chargement validé.
              </div>
            ) : (
              <Button onClick={commit} disabled={busy || result.staged === 0}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                Valider le chargement ({result.staged} lignes)
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
