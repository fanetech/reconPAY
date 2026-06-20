import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { AppShell, PageHeader } from '@/components/app-shell';
import { getCurrentUser } from '@/lib/auth';
import { formatDate } from '@/lib/format';
import { Badge } from '@/components/ui/badge';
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

interface AuditItem {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  timestamp: string;
  user: { email: string; fullName: string; role: string } | null;
}

export default async function AuditPage() {
  const user = await getCurrentUser();
  if (user && user.role !== 'SUPERVISOR' && user.role !== 'ADMIN') {
    redirect('/dashboard');
  }

  const res = await fetch(`${BACKEND_URL}/api/audit?limit=200`, {
    headers: { cookie: cookies().toString() },
    cache: 'no-store',
  });
  const items: AuditItem[] = res.ok ? await res.json() : [];

  return (
    <AppShell>
      <PageHeader
        title="Piste d'audit"
        description="Journal inaltérable des actions sensibles (RG-08, RG-13)."
      />
      <div className="p-8">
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
              {items.map((a) => (
                <TableRow key={a.id}>
                  <TableCell className="text-muted-foreground tabular-nums">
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
                      ? `${a.user.fullName} (${a.user.role})`
                      : 'système'}
                  </TableCell>
                </TableRow>
              ))}
              {items.length === 0 && (
                <TableRow>
                  <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                    Aucune entrée d&apos;audit.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </div>
    </AppShell>
  );
}
