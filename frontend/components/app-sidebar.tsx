'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  Scale,
  AlertTriangle,
  Bell,
  ScrollText,
  Settings,
  LogOut,
  Moon,
  Sun,
  ShieldCheck,
  UploadCloud,
  FolderKanban,
} from 'lucide-react';
import { useTheme } from 'next-themes';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import type { Role } from '@/lib/auth';

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles?: Role[]; // si absent : tous
}

const NAV: NavItem[] = [
  { href: '/dashboard', label: 'Tableau de bord', icon: LayoutDashboard },
  { href: '/campaigns', label: 'Campagnes', icon: FolderKanban },
  {
    href: '/import',
    label: 'Import (simple)',
    icon: UploadCloud,
    roles: ['ANALYST', 'SUPERVISOR'],
  },
  { href: '/reconciliation', label: 'Réconciliation', icon: Scale },
  { href: '/discrepancies', label: 'Écarts', icon: AlertTriangle },
  { href: '/alerts', label: 'Alertes', icon: Bell },
  {
    href: '/audit',
    label: 'Audit',
    icon: ScrollText,
    roles: ['SUPERVISOR', 'ADMIN'],
  },
  { href: '/admin', label: 'Administration', icon: Settings, roles: ['ADMIN'] },
];

export function AppSidebar({
  user,
}: {
  user: { fullName: string; role: Role; email: string };
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, setTheme } = useTheme();

  const items = NAV.filter((i) => !i.roles || i.roles.includes(user.role));

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  const roleLabel = { ANALYST: 'Analyste', SUPERVISOR: 'Superviseur', ADMIN: 'Administrateur' }[
    user.role
  ];

  return (
    <aside className="flex h-screen w-64 flex-col border-r bg-card">
      {/* Marque */}
      <div className="flex items-center gap-2.5 px-5 py-5">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <ShieldCheck className="h-5 w-5" />
        </div>
        <div className="leading-tight">
          <div className="text-sm font-semibold">Réconciliation</div>
          <div className="text-xs text-muted-foreground">Back-office paiements</div>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 space-y-1 px-3 py-2">
        {items.map((item) => {
          const active =
            pathname === item.href || pathname.startsWith(item.href + '/');
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                active
                  ? 'bg-primary/10 text-primary'
                  : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
              )}
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </Link>
          );
        })}
      </nav>

      {/* Pied : utilisateur + thème + déconnexion */}
      <div className="border-t p-3">
        <div className="mb-2 flex items-center gap-3 rounded-md px-2 py-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-secondary text-xs font-semibold">
            {user.fullName.slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1 leading-tight">
            <div className="truncate text-sm font-medium">{user.fullName}</div>
            <div className="text-xs text-muted-foreground">{roleLabel}</div>
          </div>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            className="flex-1"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4" />
            ) : (
              <Moon className="h-4 w-4" />
            )}
            Thème
          </Button>
          <Button variant="outline" size="sm" className="flex-1" onClick={logout}>
            <LogOut className="h-4 w-4" />
            Sortir
          </Button>
        </div>
      </div>
    </aside>
  );
}
