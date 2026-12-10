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
  Wand2,
  History,
  Trash2,
  Clock,
  Pencil,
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
import { ConfirmDialog, type ConfirmRequest } from '@/components/ui/confirm-dialog';

interface ScheduleConfig {
  enabled?: boolean;
  intervalMinutes?: number;
  windowMinutes?: number; // mode glissant : taille de la fenêtre
  catchUpFrom?: string; // mode rattrapage : date de départ (ISO), fixée une fois
  catchUpBlockMinutes?: number; // mode rattrapage : taille max d'un bloc par cycle
  cursorFrom?: string; // mode rattrapage : progression du curseur (géré par le backend)
  autoCommit?: boolean;
}

interface Source {
  id: string;
  kind: string;
  side: 'LEFT' | 'RIGHT';
  label: string;
  schedule?: ScheduleConfig | null;
  lastSyncAt?: string | null;
  config?: Record<string, unknown> | null;
  createdAt?: string;
  updatedAt?: string;
}

interface ColumnMapping {
  externalRef?: string;
  amount?: string;
  currency?: string;
  valueDate?: string;
  category?: string; // canal : support de paiement (mobile, web, TPE, guichet...)
  paymentMethod?: string; // moyen de paiement (Orange, Moov, Telecel, Sank, Coris...)
  counterparty?: string;
  label?: string;
}

interface UploadResult {
  batchId: string;
  staged: number;
  totalRows: number;
  errorCount: number;
  skippedDuplicates?: number;
  errors: Array<{ line: number; reason: string }>;
  headers?: string[];
  mapping?: ColumnMapping;
}

const MAPPING_FIELDS: Array<{ key: keyof ColumnMapping; label: string; required?: boolean }> = [
  { key: 'externalRef', label: 'Référence (clé de rapprochement)', required: true },
  { key: 'amount', label: 'Montant', required: true },
  { key: 'valueDate', label: 'Date de valeur', required: true },
  { key: 'currency', label: 'Devise' },
  { key: 'category', label: 'Canal (support : mobile, web, TPE…)' },
  { key: 'paymentMethod', label: 'Moyen de paiement (Orange, Moov…)' },
  { key: 'counterparty', label: 'Contrepartie' },
  { key: 'label', label: 'Statut / libellé' },
];

interface Entry {
  id: string;
  externalRef: string;
  matchingKey: string;
  amount: string;
  valueDate: string;
  counterparty: string | null;
  category: string | null;
}

interface BatchHistoryItem {
  id: string;
  status: string;
  rowCount: number;
  errorCount: number;
  inserted: number;
  skippedDuplicates?: number;
  createdAt: string;
  mapping: ColumnMapping;
  headers: string[];
}

const BATCH_STATUS_LABEL: Record<string, string> = {
  STAGED: 'En attente',
  COMMITTED: 'Chargé',
};

const SIDE_LABEL = { LEFT: 'Gauche (transactions)', RIGHT: 'Droite (règlements/paiements)' };

export function ImportManager({
  campaignId,
  role,
}: {
  campaignId: string;
  role?: string;
}) {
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
    // Rafraîchissement périodique : l'auto-import planifié (cron backend)
    // met à jour lastSyncAt sans action utilisateur — sans ce polling, la
    // date affichée resterait figée jusqu'à un rechargement manuel.
    const interval = setInterval(() => void loadSources(), 15000);
    return () => clearInterval(interval);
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
              canDelete={role === 'ADMIN'}
              onChanged={() => router.refresh()}
              onDeleted={loadSources}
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
  const [api, setApi] = useState({
    url: '',
    method: 'GET',
    apiKeyHeader: '',
    apiKey: '',
    dataPath: '',
    dateFromParam: '',
    dateToParam: '',
  });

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
              <div className="grid grid-cols-[100px_1fr] gap-2">
                <Select value={api.method} onValueChange={(v) => setApi({ ...api, method: v })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="GET">GET</SelectItem>
                    <SelectItem value="POST">POST</SelectItem>
                  </SelectContent>
                </Select>
                <Input placeholder="URL (https://…)" value={api.url} onChange={(e) => setApi({ ...api, url: e.target.value })} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Input placeholder="En-tête clé (ex. X-API-Key)" value={api.apiKeyHeader} onChange={(e) => setApi({ ...api, apiKeyHeader: e.target.value })} />
                <Input placeholder="Clé API" value={api.apiKey} onChange={(e) => setApi({ ...api, apiKey: e.target.value })} />
              </div>
              <Input placeholder="Chemin JSON vers le tableau (ex. data.items)" value={api.dataPath} onChange={(e) => setApi({ ...api, dataPath: e.target.value })} />
              <p className="text-xs text-muted-foreground">
                Fenêtre de dates (optionnel) : noms des paramètres de requête
                pour la borne basse/haute, injectés automatiquement par
                l’auto-import planifié (un seul appel, ex. <code>from</code>/<code>to</code>).
              </p>
              <div className="grid grid-cols-2 gap-2">
                <Input placeholder="Paramètre date début (ex. from)" value={api.dateFromParam} onChange={(e) => setApi({ ...api, dateFromParam: e.target.value })} />
                <Input placeholder="Paramètre date fin (ex. to)" value={api.dateToParam} onChange={(e) => setApi({ ...api, dateToParam: e.target.value })} />
              </div>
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

/**
 * Modification d'une source existante : réutilise les mêmes champs que la
 * création. Côté/type ne sont modifiables que si la source n'a encore aucune
 * ligne chargée (le backend refuse sinon avec un message explicite) — pour
 * une source déjà utilisée, seuls libellé et config de connexion changent.
 */
function EditSourceDialog({
  campaignId,
  source,
  locked,
  onUpdated,
}: {
  campaignId: string;
  source: Source;
  locked: boolean;
  onUpdated: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cfg = (source.config ?? {}) as Record<string, unknown>;
  const [form, setForm] = useState({ label: source.label, kind: source.kind, side: source.side });
  const [sql, setSql] = useState({
    host: String(cfg.host ?? ''),
    port: String(cfg.port ?? '5432'),
    database: String(cfg.database ?? ''),
    user: String(cfg.user ?? ''),
    password: '',
    query: String(cfg.query ?? ''),
  });
  const [api, setApi] = useState({
    url: String(cfg.url ?? ''),
    method: String(cfg.method ?? 'GET'),
    apiKeyHeader: String(cfg.apiKeyHeader ?? ''),
    apiKey: '',
    dataPath: String(cfg.dataPath ?? ''),
    dateFromParam: String(cfg.dateFromParam ?? ''),
    dateToParam: String(cfg.dateToParam ?? ''),
  });

  function resetFromSource() {
    setForm({ label: source.label, kind: source.kind, side: source.side });
    setSql({
      host: String(cfg.host ?? ''),
      port: String(cfg.port ?? '5432'),
      database: String(cfg.database ?? ''),
      user: String(cfg.user ?? ''),
      password: '',
      query: String(cfg.query ?? ''),
    });
    setApi({
      url: String(cfg.url ?? ''),
      method: String(cfg.method ?? 'GET'),
      apiKeyHeader: String(cfg.apiKeyHeader ?? ''),
      apiKey: '',
      dataPath: String(cfg.dataPath ?? ''),
      dateFromParam: String(cfg.dateFromParam ?? ''),
      dateToParam: String(cfg.dateToParam ?? ''),
    });
    setError(null);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body: Record<string, unknown> = { label: form.label };
      if (!locked) {
        body.kind = form.kind;
        body.side = form.side;
      }
      if (form.kind === 'SQL') {
        const config = { ...sql, port: Number(sql.port) || 5432 };
        if (!config.password) delete (config as Record<string, unknown>).password;
        body.config = config;
      }
      if (form.kind === 'API') {
        const config: Record<string, unknown> = { ...api };
        if (!config.apiKey) delete config.apiKey;
        body.config = config;
      }
      const res = await fetch(
        `/api/backend/campaigns/${campaignId}/sources/${source.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
      );
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.message ?? 'Échec de la modification');
      setOpen(false);
      onUpdated();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) resetFromSource();
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost">
          <Pencil className="h-3.5 w-3.5" /> Modifier
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Modifier la source</DialogTitle>
        </DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <div className="space-y-1.5">
            <Label>Libellé</Label>
            <Input
              value={form.label}
              onChange={(e) => setForm({ ...form, label: e.target.value })}
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Côté</Label>
              <Select
                value={form.side}
                onValueChange={(v) => setForm({ ...form, side: v as 'LEFT' | 'RIGHT' })}
                disabled={locked}
              >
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
              <Select
                value={form.kind}
                onValueChange={(v) => setForm({ ...form, kind: v })}
                disabled={locked}
              >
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
          {locked && (
            <p className="text-xs text-muted-foreground">
              Côté et type verrouillés : des lignes sont déjà chargées pour
              cette source. Supprimez-la (ou créez-en une nouvelle) pour
              changer ce paramètre.
            </p>
          )}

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
                <Input placeholder="Mot de passe (laisser vide = inchangé)" type="password" value={sql.password} onChange={(e) => setSql({ ...sql, password: e.target.value })} className="col-span-2" />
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
              <div className="grid grid-cols-[100px_1fr] gap-2">
                <Select value={api.method} onValueChange={(v) => setApi({ ...api, method: v })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="GET">GET</SelectItem>
                    <SelectItem value="POST">POST</SelectItem>
                  </SelectContent>
                </Select>
                <Input placeholder="URL (https://…)" value={api.url} onChange={(e) => setApi({ ...api, url: e.target.value })} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Input placeholder="En-tête clé (ex. X-API-Key)" value={api.apiKeyHeader} onChange={(e) => setApi({ ...api, apiKeyHeader: e.target.value })} />
                <Input placeholder="Clé API (laisser vide = inchangée)" value={api.apiKey} onChange={(e) => setApi({ ...api, apiKey: e.target.value })} />
              </div>
              <Input placeholder="Chemin JSON vers le tableau (ex. data.items)" value={api.dataPath} onChange={(e) => setApi({ ...api, dataPath: e.target.value })} />
              <div className="grid grid-cols-2 gap-2">
                <Input placeholder="Paramètre date début (ex. from)" value={api.dateFromParam} onChange={(e) => setApi({ ...api, dateFromParam: e.target.value })} />
                <Input placeholder="Paramètre date fin (ex. to)" value={api.dateToParam} onChange={(e) => setApi({ ...api, dateToParam: e.target.value })} />
              </div>
            </div>
          )}

          {error && (
            <div className="flex items-center gap-2 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
              <AlertCircle className="h-4 w-4" /> {error}
            </div>
          )}

          <Button type="submit" className="w-full" disabled={busy}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Enregistrer
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SourceCard({
  campaignId,
  source,
  canDelete = false,
  onChanged,
  onDeleted,
}: {
  campaignId: string;
  source: Source;
  canDelete?: boolean;
  onChanged: () => void;
  onDeleted?: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [preview, setPreview] = useState<Entry[]>([]);
  const [committed, setCommitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Distinct d'une erreur : « rien à faire ce cycle-ci » en mode rattrapage,
  // quand le curseur a déjà rejoint le présent.
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [remapBusy, setRemapBusy] = useState(false);
  const [remapMsg, setRemapMsg] = useState<string | null>(null);
  const [history, setHistory] = useState<BatchHistoryItem[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  // Lot rouvert depuis l'historique : il faut ré-appliquer le mapping (qui le
  // remet en STAGED) avant de pouvoir re-valider le chargement.
  const [needsRemap, setNeedsRemap] = useState(false);
  const [schedule, setSchedule] = useState<ScheduleConfig>(source.schedule ?? {});
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const [scheduleMsg, setScheduleMsg] = useState<string | null>(null);

  async function saveSchedule() {
    setScheduleBusy(true);
    setScheduleMsg(null);
    try {
      const res = await fetch(
        `/api/backend/campaigns/${campaignId}/sources/${source.id}/schedule`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(schedule),
        },
      );
      if (!res.ok) throw new Error();
      setScheduleMsg('Planification enregistrée.');
      onChanged();
    } catch {
      setScheduleMsg('Échec de l’enregistrement.');
    } finally {
      setScheduleBusy(false);
    }
  }

  async function loadHistory() {
    const res = await fetch(
      `/api/backend/campaigns/${campaignId}/sources/${source.id}/batches`,
      { cache: 'no-store' },
    );
    if (res.ok) setHistory(await res.json());
  }

  useEffect(() => {
    void loadHistory();
    // Rafraîchissement périodique : l'auto-import planifié (cron backend)
    // peut créer un nouveau lot sans action de l'utilisateur sur cette page —
    // sans ce polling, il ne serait visible qu'après un rechargement manuel.
    const interval = setInterval(() => void loadHistory(), 15000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source.id]);

  async function loadPreview(batchId: string) {
    const pv = await fetch(
      `/api/backend/campaigns/${campaignId}/batches/${batchId}/preview?limit=20`,
      { cache: 'no-store' },
    );
    if (pv.ok) setPreview((await pv.json()).entries);
  }

  /**
   * Rouvre un lot de l'historique (même déjà chargé) pour modifier son
   * mapping : on reconstitue le contexte de travail (result + mapping +
   * aperçu) et on ouvre le formulaire de mapping, comme pour un upload frais.
   */
  async function editBatch(item: BatchHistoryItem) {
    setError(null);
    setRemapMsg(null);
    setCommitted(false);
    setNeedsRemap(true);
    setResult({
      batchId: item.id,
      staged: item.inserted,
      totalRows: item.rowCount,
      errorCount: item.errorCount,
      errors: [],
      headers: item.headers,
      mapping: item.mapping,
    });
    setMapping(item.mapping ?? {});
    await loadPreview(item.id);
  }

  const ACCEPTED_EXTENSIONS = ['.csv', '.xlsx', '.xls'];
  function isAcceptedFile(f: File): boolean {
    const name = f.name.toLowerCase();
    return ACCEPTED_EXTENSIONS.some((ext) => name.endsWith(ext));
  }

  function onDrop(e: React.DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    setDragOver(false);
    const dropped = e.dataTransfer.files?.[0];
    if (!dropped) return;
    if (!isAcceptedFile(dropped)) {
      setError('Format non supporté. Fichiers acceptés : .csv, .xlsx, .xls');
      return;
    }
    setError(null);
    setFile(dropped);
  }

  async function upload() {
    if (!file) return;
    setBusy(true);
    setError(null);
    setResult(null);
    setPreview([]);
    setCommitted(false);
    setNeedsRemap(false);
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
      setMapping(data.mapping ?? {});
      await loadPreview(data.batchId);
      await loadHistory();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setBusy(false);
    }
  }

  async function importConnector() {
    setBusy(true);
    setError(null);
    setInfoMsg(null);
    setResult(null);
    setPreview([]);
    setCommitted(false);
    setNeedsRemap(false);
    try {
      const res = await fetch(
        `/api/backend/campaigns/${campaignId}/sources/${source.id}/import`,
        { method: 'POST' },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.message ?? 'Échec');
      // Mode rattrapage : le curseur a déjà rejoint le présent, rien à
      // importer ce cycle-ci — distinct d'un import qui aurait échoué.
      if (data.caughtUp) {
        setInfoMsg(
          'Rattrapage à jour : le curseur a déjà rejoint la date actuelle, rien de nouveau à importer.',
        );
        setResult(null);
        await loadHistory();
        return;
      }
      setResult(data);
      setMapping(data.mapping ?? {});
      await loadPreview(data.batchId);
      await loadHistory();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setBusy(false);
    }
  }

  /** Corrige le mapping de colonnes sans réupload (renormalise depuis rawData). */
  async function applyMapping() {
    if (!result) return;
    setRemapBusy(true);
    setRemapMsg(null);
    try {
      const res = await fetch(
        `/api/backend/campaigns/${campaignId}/batches/${result.batchId}/mapping`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mapping }),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.message ?? 'Échec');
      setResult((r) => (r ? { ...r, ...data } : data));
      await loadPreview(result.batchId);
      await loadHistory();
      setNeedsRemap(false);
      setRemapMsg('Mapping appliqué. Vous pouvez maintenant valider.');
    } catch (e) {
      setRemapMsg(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setRemapBusy(false);
    }
  }

  const isFile = source.kind === 'CSV' || source.kind === 'EXCEL';
  // Proxy client : verrouille côté/type dès qu'un lot committé a inséré des
  // lignes. Le backend est l'autorité finale (recompte les LedgerEntry).
  const hasLoadedData = history.some(
    (h) => h.status === 'COMMITTED' && h.inserted > 0,
  );

  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);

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
        await loadHistory();
      }
    } finally {
      setBusy(false);
    }
  }

  /** Supprime la source et toutes ses données (ADMIN uniquement). */
  async function deleteSource() {
    setDeleting(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/backend/campaigns/${campaignId}/sources/${source.id}`,
        { method: 'DELETE' },
      );
      if (!res.ok) {
        const d = await res.json().catch(() => null);
        throw new Error(d?.message ?? 'Échec de la suppression');
      }
      onChanged();
      onDeleted?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur');
      setConfirmDelete(false);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-base">
              {source.label}
              <Badge variant={source.side === 'LEFT' ? 'default' : 'secondary'}>
                {SIDE_LABEL[source.side]}
              </Badge>
              <Badge variant="muted">{source.kind}</Badge>
            </CardTitle>
            {(source.createdAt || source.updatedAt) && (
              <p className="text-xs text-muted-foreground">
                {source.createdAt && <>Créée le {formatDate(source.createdAt)}</>}
                {source.updatedAt &&
                  source.updatedAt !== source.createdAt && (
                    <> · Modifiée le {formatDate(source.updatedAt)}</>
                  )}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2">
          <EditSourceDialog
            campaignId={campaignId}
            source={source}
            locked={hasLoadedData}
            onUpdated={() => {
              onChanged();
              void loadHistory();
            }}
          />
          {canDelete &&
            (confirmDelete ? (
              <div className="flex items-center gap-2">
                <span className="text-xs text-destructive">
                  Supprimer la source et toutes ses données (lots, lignes,
                  rapprochements) ?
                </span>
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={deleteSource}
                  disabled={deleting}
                >
                  {deleting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  Confirmer
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setConfirmDelete(false)}
                  disabled={deleting}
                >
                  Annuler
                </Button>
              </div>
            ) : (
              <Button
                size="sm"
                variant="ghost"
                className="text-destructive"
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 className="h-3.5 w-3.5" /> Supprimer
              </Button>
            ))}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {isFile ? (
          <div className="flex flex-wrap items-center gap-3">
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={onDrop}
              className={`flex flex-1 cursor-pointer items-center gap-2 rounded-md border border-dashed px-3 py-2 text-sm transition-colors ${
                dragOver ? 'border-primary bg-accent' : 'hover:bg-accent'
              }`}
            >
              <UploadCloud className="h-4 w-4 text-muted-foreground" />
              <span className="truncate">
                {file ? file.name : 'Choisir un fichier ou glisser-déposer…'}
              </span>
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
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <span className="text-sm text-muted-foreground">
                Source {source.kind} configurée. Lancez l’import pour récupérer les données.
              </span>
              <Button onClick={importConnector} disabled={busy} variant="secondary">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
                Importer
              </Button>
            </div>
            {infoMsg && (
              <p className="text-sm text-muted-foreground">{infoMsg}</p>
            )}

            <div className="space-y-2 rounded-md border p-3">
              <div className="flex items-center gap-1.5 text-sm font-medium">
                <Clock className="h-3.5 w-3.5" /> Auto-import planifié
              </div>
              <Toggle
                checked={schedule.enabled ?? false}
                onChange={(v) => setSchedule((s) => ({ ...s, enabled: v }))}
                label="Activer"
              />
              {schedule.enabled && (
                <>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Field label="Intervalle de rappel (minutes)">
                      <Input
                        type="number"
                        min={1}
                        value={schedule.intervalMinutes ?? ''}
                        onChange={(e) =>
                          setSchedule((s) => ({
                            ...s,
                            intervalMinutes: Number(e.target.value) || undefined,
                          }))
                        }
                        placeholder="ex. 15"
                      />
                    </Field>
                  </div>
                  {source.kind === 'API' && (
                    <div className="space-y-2 rounded-md border border-dashed p-3">
                      <Field label="Fenêtrage des dates">
                        <Select
                          value={
                            schedule.catchUpFrom ? 'catchup' : 'sliding'
                          }
                          onValueChange={(v) =>
                            setSchedule((s) =>
                              v === 'catchup'
                                ? {
                                    ...s,
                                    windowMinutes: undefined,
                                    catchUpFrom: s.catchUpFrom ?? new Date().toISOString().slice(0, 16),
                                  }
                                : {
                                    ...s,
                                    catchUpFrom: undefined,
                                    cursorFrom: undefined,
                                    catchUpBlockMinutes: undefined,
                                  },
                            )
                          }
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="sliding">
                              Glissant (dernières N minutes)
                            </SelectItem>
                            <SelectItem value="catchup">
                              Rattrapage progressif (depuis une date fixe)
                            </SelectItem>
                          </SelectContent>
                        </Select>
                      </Field>

                      {!schedule.catchUpFrom && (
                        <Field label="Fenêtre de dates glissante (minutes)">
                          <Input
                            type="number"
                            min={1}
                            value={schedule.windowMinutes ?? ''}
                            onChange={(e) =>
                              setSchedule((s) => ({
                                ...s,
                                windowMinutes: Number(e.target.value) || undefined,
                              }))
                            }
                            placeholder="ex. 1440 (24h)"
                          />
                        </Field>
                      )}

                      {schedule.catchUpFrom && (
                        <>
                          <p className="text-xs text-muted-foreground">
                            Chaque cycle importe depuis le point atteint
                            jusqu&apos;à la date actuelle, puis continue
                            d&apos;avancer à mesure que le temps passe. Le
                            curseur ne recule jamais.
                          </p>
                          <div className="grid gap-2 sm:grid-cols-2">
                            <Field label="Date de départ (fixée une fois)">
                              <Input
                                type="datetime-local"
                                value={schedule.catchUpFrom.slice(0, 16)}
                                onChange={(e) =>
                                  setSchedule((s) => ({
                                    ...s,
                                    catchUpFrom: e.target.value,
                                    // Repartir de la nouvelle date de départ
                                    // tant qu'aucun cycle n'a encore avancé
                                    // le curseur au-delà.
                                    cursorFrom: s.cursorFrom ?? undefined,
                                  }))
                                }
                              />
                            </Field>
                            <Field label="Taille max d'un bloc par cycle (minutes, optionnel)">
                              <Input
                                type="number"
                                min={1}
                                value={schedule.catchUpBlockMinutes ?? ''}
                                onChange={(e) =>
                                  setSchedule((s) => ({
                                    ...s,
                                    catchUpBlockMinutes: Number(e.target.value) || undefined,
                                  }))
                                }
                                placeholder="ex. 1440 (borne le rattrapage à 24h/cycle)"
                              />
                            </Field>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            Progression actuelle :{' '}
                            {schedule.cursorFrom
                              ? formatDate(schedule.cursorFrom)
                              : 'pas encore démarré'}
                            .
                          </p>
                        </>
                      )}
                    </div>
                  )}
                  <Toggle
                    checked={schedule.autoCommit ?? false}
                    onChange={(v) => setSchedule((s) => ({ ...s, autoCommit: v }))}
                    label="Valider automatiquement si 0 erreur"
                  />
                  <p className="text-xs text-muted-foreground">
                    Un seul appel par cycle (pas de pagination). Sans
                    auto-validation, chaque cycle charge en attente et un
                    humain valide dans l’historique.
                    {source.lastSyncAt && (
                      <> Dernier auto-import : {formatDate(source.lastSyncAt)}.</>
                    )}
                  </p>
                </>
              )}
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={saveSchedule}
                  disabled={scheduleBusy}
                >
                  {scheduleBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Clock className="h-3.5 w-3.5" />
                  )}
                  Enregistrer la planification
                </Button>
                {scheduleMsg && (
                  <span className="text-xs text-muted-foreground">{scheduleMsg}</span>
                )}
              </div>
            </div>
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
              {!!result.skippedDuplicates && (
                <Badge variant="muted">
                  {result.skippedDuplicates} déjà chargées (ignorées)
                </Badge>
              )}
              <Badge variant="muted">{result.totalRows} lignes lues</Badge>
            </div>

            {!committed && result.headers && result.headers.length > 0 && (
              <div className="space-y-2 rounded-md border p-3">
                <div className="flex items-center gap-1.5 text-sm font-medium">
                  <Wand2 className="h-3.5 w-3.5" /> Mapping des colonnes
                </div>
                <p className="text-xs text-muted-foreground">
                  Le champ « Référence » sert de clé de rapprochement. Il est
                  pré-rempli avec la clé déclarée dans l’onglet Règles
                  (Clé de rapprochement) si elle correspond à une colonne du
                  fichier, sinon deviné automatiquement. Corrigez si besoin,
                  puis appliquez sans recharger le fichier.
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {MAPPING_FIELDS.map((f) => (
                    <div key={f.key} className="space-y-1">
                      <Label className="text-xs text-muted-foreground">
                        {f.label}
                        {f.required && ' *'}
                      </Label>
                      <Select
                        value={mapping[f.key] ?? '__none__'}
                        onValueChange={(v) =>
                          setMapping((m) => ({
                            ...m,
                            [f.key]: v === '__none__' ? undefined : v,
                          }))
                        }
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="—" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__">—</SelectItem>
                          {result.headers!.map((h) => (
                            <SelectItem key={h} value={h}>
                              {h}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={applyMapping}
                    disabled={remapBusy}
                  >
                    {remapBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Wand2 className="h-3.5 w-3.5" />
                    )}
                    Appliquer le mapping
                  </Button>
                  {remapMsg && (
                    <span className="text-xs text-muted-foreground">{remapMsg}</span>
                  )}
                </div>
              </div>
            )}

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
              <div className="space-y-1">
                <Button
                  onClick={() =>
                    setConfirmRequest({
                      title: 'Valider le chargement ?',
                      description: `${result.staged} lignes seront ajoutées au registre de la campagne et prises en compte au prochain rapprochement.`,
                      confirmLabel: 'Valider',
                      onConfirm: commit,
                    })
                  }
                  disabled={busy || result.staged === 0 || needsRemap}
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  Valider le chargement ({result.staged} lignes)
                </Button>
                {needsRemap && (
                  <p className="text-xs text-muted-foreground">
                    Modification d’un chargement existant : ajustez le mapping
                    puis cliquez « Appliquer le mapping » avant de valider.
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {history.length > 0 && (
          <div className="rounded-md border">
            <button
              type="button"
              onClick={() => setHistoryOpen((o) => !o)}
              className="flex w-full items-center gap-1.5 px-3 py-2 text-sm font-medium hover:bg-accent"
            >
              <History className="h-3.5 w-3.5" />
              Historique des chargements ({history.length})
            </button>
            {historyOpen && (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Statut</TableHead>
                    <TableHead className="text-right">Lignes valides</TableHead>
                    <TableHead className="text-right">Invalides</TableHead>
                    <TableHead className="text-right">Lues</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {history.map((h) => (
                    <TableRow key={h.id}>
                      <TableCell className="text-muted-foreground">
                        {formatDate(h.createdAt)}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-1">
                          <Badge variant={h.status === 'COMMITTED' ? 'success' : 'muted'}>
                            {BATCH_STATUS_LABEL[h.status] ?? h.status}
                          </Badge>
                          {!!h.skippedDuplicates && (
                            <span className="text-xs text-muted-foreground">
                              {h.skippedDuplicates} déjà chargées (ignorées)
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{h.inserted}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {h.errorCount > 0 ? (
                          <span className="text-warning">{h.errorCount}</span>
                        ) : (
                          0
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{h.rowCount}</TableCell>
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => editBatch(h)}
                        >
                          <Wand2 className="h-3.5 w-3.5" /> Modifier le mapping
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        )}
      </CardContent>
      <ConfirmDialog request={confirmRequest} onClose={() => setConfirmRequest(null)} />
    </Card>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

/** Interrupteur (toggle) accessible, sans dépendance externe. */
function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex items-center gap-2 text-sm hover:text-foreground"
    >
      <span
        className={`flex h-5 w-9 shrink-0 items-center rounded-full px-0.5 transition-colors ${
          checked ? 'bg-primary' : 'bg-muted-foreground/30'
        }`}
      >
        <span
          className={`h-4 w-4 rounded-full bg-background shadow transition-transform ${
            checked ? 'translate-x-4' : 'translate-x-0'
          }`}
        />
      </span>
      {label}
    </button>
  );
}
