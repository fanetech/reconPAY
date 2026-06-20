import { FileSpreadsheet, FileText } from 'lucide-react';
import { AppShell, PageHeader } from '@/components/app-shell';
import { getCurrentUser } from '@/lib/auth';
import { Button } from '@/components/ui/button';
import { DashboardCharts } from '@/components/DashboardCharts';

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const user = await getCurrentUser();
  const canRegulatory = user?.role === 'SUPERVISOR' || user?.role === 'ADMIN';

  return (
    <AppShell>
      <PageHeader
        title="Tableau de bord"
        description="Pilotage temps quasi-réel de la réconciliation et des anomalies."
        actions={
          <>
            <Button variant="outline" asChild>
              <a href="/api/backend/reports/daily.xlsx">
                <FileSpreadsheet className="h-4 w-4" />
                Excel
              </a>
            </Button>
            {canRegulatory && (
              <Button variant="outline" asChild>
                <a href="/api/backend/reports/daily.pdf">
                  <FileText className="h-4 w-4" />
                  PDF réglementaire
                </a>
              </Button>
            )}
          </>
        }
      />
      <div className="p-8">
        <DashboardCharts />
      </div>
    </AppShell>
  );
}
