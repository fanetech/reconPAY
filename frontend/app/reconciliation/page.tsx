import {
  fetchDiscrepancies,
  fetchReconStats,
  fetchReferenceData,
  fetchSessions,
} from '@/lib/api';
import { AppShell, PageHeader } from '@/components/app-shell';
import { formatDate, formatFcfa, formatPercent } from '@/lib/format';
import { RunReconciliationButton } from '@/components/RunReconciliationButton';
import { TransactionsTable } from '@/components/TransactionsTable';
import { DiscrepancyTypeBadge } from '@/components/status-badges';
import {
  Card,
  CardContent,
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

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <Card>
      <CardContent className="p-5">
        <div className="text-xs uppercase tracking-wide text-muted-foreground">
          {label}
        </div>
        <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
      </CardContent>
    </Card>
  );
}

export default async function ReconciliationPage() {
  const [stats, sessions, reference, discrepancies] = await Promise.all([
    fetchReconStats(),
    fetchSessions(),
    fetchReferenceData(),
    fetchDiscrepancies(),
  ]);
  const last = sessions?.[0] ?? null;

  return (
    <AppShell>
      <PageHeader
        title="Réconciliation"
        description="Rapprochement automatique transactions ↔ règlements partenaires."
        actions={<RunReconciliationButton />}
      />

      <div className="space-y-8 p-8">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Stat
            label="Taux de matching"
            value={last ? formatPercent(last.autoMatchRate) : '—'}
          />
          <Stat label="Rapprochées" value={stats?.matched ?? '—'} />
          <Stat label="En attente" value={stats?.pending ?? '—'} />
          <Stat label="Écarts" value={stats?.openDiscrepancies ?? '—'} />
        </div>

        {last && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Dernière session</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-3 text-sm text-muted-foreground sm:grid-cols-4">
              <span>Traités : {last.totalProcessed}</span>
              <span>Appariés : {last.matchedCount}</span>
              <span>Écarts : {last.discrepancyCount}</span>
              <span>Terminée : {formatDate(last.finishedAt)}</span>
            </CardContent>
          </Card>
        )}

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Transactions</h2>
          {reference ? (
            <TransactionsTable reference={reference} />
          ) : (
            <p className="text-sm text-destructive">Backend injoignable.</p>
          )}
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">
            Écarts détectés ({discrepancies?.length ?? 0})
          </h2>
          <div className="rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Type</TableHead>
                  <TableHead>Réf. transaction</TableHead>
                  <TableHead>Réf. règlement</TableHead>
                  <TableHead className="text-right">Écart</TableHead>
                  <TableHead>Commentaire</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(discrepancies ?? []).slice(0, 50).map((d) => (
                  <TableRow key={d.id}>
                    <TableCell>
                      <DiscrepancyTypeBadge type={d.suggestedType ?? d.type} />
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {d.transaction?.externalRef ?? '—'}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {d.settlement?.partnerRef ?? '—'}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatFcfa(d.amountGap)}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {d.comment ?? '—'}
                    </TableCell>
                  </TableRow>
                ))}
                {(!discrepancies || discrepancies.length === 0) && (
                  <TableRow>
                    <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                      Aucun écart. Lancez une réconciliation.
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
