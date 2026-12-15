import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { AppSidebar } from '@/components/app-sidebar';

/**
 * Coquille des pages authentifiées : sidebar + zone de contenu défilante.
 * Redirige vers /login si non authentifié.
 */
export async function AppShell({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  // Temporary password not replaced yet: no page is usable before that.
  if (user.mustChangePassword) redirect('/change-password');

  const sidebarCollapsed = cookies().get('sidebar_collapsed')?.value === '1';

  return (
    <div className="flex h-screen overflow-hidden">
      <AppSidebar user={user} defaultCollapsed={sidebarCollapsed} />
      <div className="flex-1 overflow-y-auto">{children}</div>
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 border-b px-8 py-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && (
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
