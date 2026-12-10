'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  Scale,
  AlertTriangle,
  Bell,
  Mail,
  ScrollText,
  Settings,
  LogOut,
  Moon,
  Sun,
  UploadCloud,
  FolderKanban,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import { useTheme } from 'next-themes';
import { cn } from '@/lib/utils';
import { Logo } from '@/components/logo';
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
  { href: '/alerts', label: 'Alertes', icon: Bell },
  {
    href: '/notifications',
    label: 'Notifications',
    icon: Mail,
    roles: ['SUPERVISOR', 'ADMIN'],
  },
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
  defaultCollapsed = false,
}: {
  defaultCollapsed?: boolean;
  user: {
    fullName: string;
    role: Role;
    email: string;
    organizationName?: string;
  };
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const [collapsed, setCollapsed] = useState(defaultCollapsed);

  function toggleSidebar() {
    const next = !collapsed;
    setCollapsed(next);
    // A cookie lets the server render the right width on the first paint.
    document.cookie = `sidebar_collapsed=${next ? '1' : '0'}; path=/; max-age=31536000; samesite=lax`;
    // Drops cached pages that were rendered with the previous value.
    router.refresh();
  }

  const toggleLabel = collapsed ? 'Déplier le menu' : 'Replier le menu';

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
    <aside
      className={cn(
        'flex h-screen shrink-0 flex-col border-r bg-card transition-[width] duration-200',
        collapsed ? 'w-16' : 'w-64',
      )}
    >
      {/* Marque */}
      <div
        className={cn(
          'flex items-center gap-2.5 py-5',
          collapsed ? 'flex-col px-2' : 'px-5',
        )}
      >
        <div className="flex h-9 w-9 shrink-0 items-center justify-center">
          <Logo className="h-full w-full" />
        </div>
        {!collapsed && (
          <div className="min-w-0 flex-1 leading-tight">
            <div className="text-sm font-semibold">reconPAY</div>
            <div className="truncate text-xs text-muted-foreground">
              {user.organizationName ?? 'Back-office paiements'}
            </div>
          </div>
        )}
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 shrink-0 text-muted-foreground"
          onClick={toggleSidebar}
          aria-label={toggleLabel}
          aria-expanded={!collapsed}
          title={toggleLabel}
        >
          {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
        </Button>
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
              aria-label={collapsed ? item.label : undefined}
              title={collapsed ? item.label : undefined}
              className={cn(
                'flex items-center gap-3 rounded-md py-2 text-sm font-medium transition-colors',
                collapsed ? 'justify-center px-0' : 'px-3',
                active
                  ? 'bg-primary/10 text-primary'
                  : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </Link>
          );
        })}
      </nav>

      {/* Pied : utilisateur + thème + déconnexion */}
      <div className="border-t p-3">
        <div
          className={cn(
            'mb-2 flex items-center gap-3 rounded-md py-2',
            collapsed ? 'justify-center' : 'px-2',
          )}
          title={collapsed ? `${user.fullName} (${roleLabel})` : undefined}
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-semibold">
            {user.fullName.slice(0, 1).toUpperCase()}
          </div>
          {!collapsed && (
            <div className="min-w-0 flex-1 leading-tight">
              <div className="truncate text-sm font-medium">{user.fullName}</div>
              <div className="text-xs text-muted-foreground">{roleLabel}</div>
            </div>
          )}
        </div>
        <div className={cn('flex gap-2', collapsed && 'flex-col items-center')}>
          <Button
            variant="outline"
            size="sm"
            className={collapsed ? 'w-8 px-0' : 'flex-1'}
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            aria-label={collapsed ? 'Thème' : undefined}
            title={collapsed ? 'Thème' : undefined}
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4" />
            ) : (
              <Moon className="h-4 w-4" />
            )}
            {!collapsed && 'Thème'}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className={collapsed ? 'w-8 px-0' : 'flex-1'}
            onClick={logout}
            aria-label={collapsed ? 'Sortir' : undefined}
            title={collapsed ? 'Sortir' : undefined}
          >
            <LogOut className="h-4 w-4" />
            {!collapsed && 'Sortir'}
          </Button>
        </div>
      </div>
    </aside>
  );
}
