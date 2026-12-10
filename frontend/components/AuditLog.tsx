'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { PaginationBar } from '@/components/pagination-bar';
import { formatDate } from '@/lib/format';

type RoleCode = 'ANALYST' | 'SUPERVISOR' | 'ADMIN';

interface AuditItem {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  userId: string | null;
  details: AuditDetails | null;
  timestamp: string;
  user: { email: string; fullName: string; role: RoleCode } | null;
}

interface AuditDetails {
  method?: string;
  path?: string;
  body?: Record<string, unknown>;
}

interface AuditPage {
  items: AuditItem[];
  total: number;
  page: number;
  pageSize: number;
}

interface FilterOptions {
  users: { id: string; fullName: string; email: string; role: RoleCode }[];
  actions: string[];
}

const ROLE_LABEL: Record<RoleCode, string> = {
  ANALYST: 'Analyste',
  SUPERVISOR: 'Superviseur',
  ADMIN: 'Administrateur',
};

// Valeur sentinelle : Radix Select refuse la chaîne vide comme valeur d'item.
const ALL = '__all__';
const PAGE_SIZE = 30;

interface Filters {
  role: string;
  userId: string;
  action: string;
  from: string;
  to: string;
}

const formatValue = (v: unknown): string =>
  typeof v === 'string' ? v : JSON.stringify(v, null, 2);

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[9rem_1fr] gap-3 border-b py-2 text-sm last:border-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

function AuditDetailDialog({
  entry,
  onClose,
  onFilterUser,
}: {
  entry: AuditItem;
  onClose: () => void;
  onFilterUser: (userId: string) => void;
}) {
  const body = Object.entries(entry.details?.body ?? {});
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary" className="font-mono text-xs">
              {entry.action}
            </Badge>
            <span className="text-sm font-normal text-muted-foreground">
              {formatDate(entry.timestamp)}
            </span>
          </DialogTitle>
        </DialogHeader>

        <dl>
          <DetailRow label="Auteur">
            {entry.user ? (
              <>
                {entry.user.fullName}{' '}
                <span className="text-muted-foreground">
                  ({ROLE_LABEL[entry.user.role] ?? entry.user.role})
                </span>
                <div className="text-muted-foreground">{entry.user.email}</div>
              </>
            ) : (
              'Système (aucun utilisateur associé)'
            )}
          </DetailRow>
          <DetailRow label="Entité">
            {entry.entityType}
            {entry.entityId && (
              <div className="font-mono text-xs text-muted-foreground">
                {entry.entityId}
              </div>
            )}
          </DetailRow>
          {entry.details?.method && (
            <DetailRow label="Requête">
              <span className="font-mono text-xs">
                {entry.details.method} {entry.details.path}
              </span>
            </DetailRow>
          )}
          <DetailRow label="Données envoyées">
            {body.length === 0 ? (
              <span className="text-muted-foreground">Aucune donnée.</span>
            ) : (
              <ul className="space-y-1.5">
                {body.map(([k, v]) => (
                  <li key={k}>
                    <span className="text-muted-foreground">{k} : </span>
                    <span className="whitespace-pre-wrap font-mono text-xs">
                      {formatValue(v)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </DetailRow>
          <DetailRow label="Identifiant">
            <span className="font-mono text-xs text-muted-foreground">{entry.id}</span>
          </DetailRow>
        </dl>

        {entry.userId && (
          <div className="flex justify-end">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                onFilterUser(entry.userId as string);
                onClose();
              }}
            >
              Voir toutes les actions de cet utilisateur
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

const EMPTY: Filters = { role: ALL, userId: ALL, action: ALL, from: '', to: '' };

export function AuditLog() {
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AuditPage | null>(null);
  const [options, setOptions] = useState<FilterOptions>({ users: [], actions: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<AuditItem | null>(null);
  const requestId = useRef(0);

  useEffect(() => {
    fetch('/api/backend/audit/filters', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((o: FilterOptions | null) => o && setOptions(o))
      .catch(() => undefined);
  }, []);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(PAGE_SIZE),
    });
    if (filters.role !== ALL) params.set('role', filters.role);
    if (filters.userId !== ALL) params.set('userId', filters.userId);
    if (filters.action !== ALL) params.set('action', filters.action);
    if (filters.from) params.set('from', filters.from);
    if (filters.to) params.set('to', filters.to);
    try {
      const res = await fetch(`/api/backend/audit?${params}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`Erreur ${res.status}`);
      const json = (await res.json()) as AuditPage;
      // Ignore une réponse périmée si un filtre a changé entre-temps.
      if (id === requestId.current) setData(json);
    } catch (e) {
      if (id === requestId.current) {
        setError(e instanceof Error ? e.message : 'Chargement impossible');
      }
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [filters, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const update = (patch: Partial<Filters>) => {
    setFilters((f) => ({ ...f, ...patch }));
    setPage(1);
  };

  const active =
    filters.role !== ALL ||
    filters.userId !== ALL ||
    filters.action !== ALL ||
    filters.from !== '' ||
    filters.to !== '';

  // Un utilisateur n'a de sens que dans le rôle choisi.
  const visibleUsers =
    filters.role === ALL
      ? options.users
      : options.users.filter((u) => u.role === filters.role);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 rounded-lg border p-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">Rôle</label>
          <Select
            value={filters.role}
            onValueChange={(v) => {
              const stillValid =
                v === ALL ||
                options.users.find((u) => u.id === filters.userId)?.role === v;
              update({ role: v, ...(stillValid ? {} : { userId: ALL }) });
            }}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Tous les rôles</SelectItem>
              {(Object.keys(ROLE_LABEL) as RoleCode[]).map((r) => (
                <SelectItem key={r} value={r}>
                  {ROLE_LABEL[r]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">Utilisateur</label>
          <Select value={filters.userId} onValueChange={(v) => update({ userId: v })}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Tous les utilisateurs</SelectItem>
              {visibleUsers.map((u) => (
                <SelectItem key={u.id} value={u.id}>
                  {u.fullName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">Action</label>
          <Select value={filters.action} onValueChange={(v) => update({ action: v })}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Toutes les actions</SelectItem>
              {options.actions.map((a) => (
                <SelectItem key={a} value={a}>
                  <span className="font-mono text-xs">{a}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">Du</label>
          <Input
            type="date"
            value={filters.from}
            max={filters.to || undefined}
            onChange={(e) => update({ from: e.target.value })}
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">Au</label>
          <Input
            type="date"
            value={filters.to}
            min={filters.from || undefined}
            onChange={(e) => update({ to: e.target.value })}
          />
        </div>
      </div>

      {active && (
        <div>
          <Button variant="ghost" size="sm" onClick={() => update(EMPTY)}>
            <X className="mr-1 h-4 w-4" />
            Effacer les filtres
          </Button>
        </div>
      )}

      {error && (
        <p className="text-sm text-destructive">Chargement impossible : {error}</p>
      )}

      <div className="rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Horodatage</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>Entité</TableHead>
              <TableHead>Utilisateur</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(data?.items ?? []).map((a) => (
              <TableRow
                key={a.id}
                tabIndex={0}
                role="button"
                aria-label={`Détails de l'action ${a.action}`}
                className="cursor-pointer"
                onClick={() => setSelected(a)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelected(a);
                  }
                }}
              >
                <TableCell className="tabular-nums text-muted-foreground">
                  {formatDate(a.timestamp)}
                </TableCell>
                <TableCell>
                  <Badge variant="secondary" className="font-mono text-xs">
                    {a.action}
                  </Badge>
                </TableCell>
                <TableCell>{a.entityType}</TableCell>
                <TableCell>
                  {a.user
                    ? `${a.user.fullName} (${ROLE_LABEL[a.user.role] ?? a.user.role})`
                    : 'système'}
                </TableCell>
              </TableRow>
            ))}
            {!loading && data?.items.length === 0 && (
              <TableRow>
                <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                  {active
                    ? 'Aucune entrée ne correspond à ces filtres.'
                    : "Aucune entrée d'audit."}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
        {data && (
          <PaginationBar
            page={data.page}
            pageSize={data.pageSize}
            total={data.total}
            onChange={setPage}
            loading={loading}
          />
        )}
      </div>

      {selected && (
        <AuditDetailDialog
          entry={selected}
          onClose={() => setSelected(null)}
          onFilterUser={(userId) => update({ userId, role: ALL })}
        />
      )}
    </div>
  );
}
