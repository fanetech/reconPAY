import { cookies } from 'next/headers';
import { AppShell, PageHeader } from '@/components/app-shell';
import { getCurrentUser } from '@/lib/auth';
import { formatDate, formatFcfa } from '@/lib/format';
import { DiscrepancyActions } from '@/components/DiscrepancyActions';
import {
  DiscrepancyStatusBadge,
  DiscrepancyTypeBadge,
} from '@/components/status-badges';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

export const dynamic = 'force-dynamic';

const BACKEND_URL =
  process.env.BACKEND_INTERNAL_URL ?? 'http://localhost:3001';

interface DiscrepancyItem {
  id: string;
  type: string;
  status: string;
  suggestedType: string | null;
  amountGap: string | null;
  comment: string | null;
  createdAt: string;
  transaction: { externalRef: string; amount: string } | null;
  settlement: { partnerRef: string; amount: string } | null;
}

async function fetchDiscrepancies(): Promise<DiscrepancyItem[]> {
  const res = await fetch(`${BACKEND_URL}/api/discrepancies`, {
    headers: { cookie: cookies().toString() },
    cache: 'no-store',
  });
  return res.ok ? res.json() : [];
}

export default async function DiscrepanciesPage() {
  const user = await getCurrentUser();
  const items = await fetchDiscrepancies();
  const toValidate = items.filter((d) => d.status === 'TO_ADJUST');
  const role = user!.role;

  return (
    <AppShell>
      <PageHeader
        title="Gestion des écarts"
        description="Qualification, résolution et validation des écarts de réconciliation."
      />

      <div className="space-y-8 p-8">
        {role === 'SUPERVISOR' && (
          <Card className="border-warning/40 bg-warning/5">
            <CardHeader>
              <CardTitle className="text-base text-warning">
                Ajustements à valider ({toValidate.length})
              </CardTitle>
              <CardDescription>
                Séparation des tâches : vous ne pouvez pas valider un ajustement
                que vous avez résolu (RG-07).
              </CardDescription>
            </CardHeader>
            <CardContent>
              {toValidate.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Aucun ajustement en attente.
                </p>
              ) : (
                <ul className="space-y-2">
                  {toValidate.map((d) => (
                    <li
                      key={d.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-3"
                    >
                      <div className="flex items-center gap-3 text-sm">
                        <DiscrepancyTypeBadge type={d.type} />
                        <span className="font-mono text-xs text-muted-foreground">
                          {d.transaction?.externalRef ?? d.settlement?.partnerRef}
                        </span>
                      </div>
                      <DiscrepancyActions id={d.id} status={d.status} role={role} />
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        )}

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Tous les écarts ({items.length})</h2>
          <div className="rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Type</TableHead>
                  <TableHead>Référence</TableHead>
                  <TableHead className="text-right">Écart</TableHead>
                  <TableHead>Statut</TableHead>
                  <TableHead>Créé le</TableHead>
                  <TableHead>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell>
                      <DiscrepancyTypeBadge type={d.suggestedType ?? d.type} />
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {d.transaction?.externalRef ?? d.settlement?.partnerRef ?? '—'}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatFcfa(d.amountGap)}
                    </TableCell>
                    <TableCell>
                      <DiscrepancyStatusBadge status={d.status} />
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {formatDate(d.createdAt)}
                    </TableCell>
                    <TableCell>
                      <DiscrepancyActions id={d.id} status={d.status} role={role} />
                    </TableCell>
                  </TableRow>
                ))}
                {items.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                      Aucun écart.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
