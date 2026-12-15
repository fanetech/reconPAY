'use client';

import { CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { toast, useToasts, type ToastKind } from '@/lib/toast';
import { cn } from '@/lib/utils';

const STYLE: Record<ToastKind, { box: string; icon: string; Icon: typeof Info }> = {
  success: {
    box: 'border-emerald-500/40',
    icon: 'text-emerald-500',
    Icon: CheckCircle2,
  },
  error: {
    box: 'border-destructive/50',
    icon: 'text-destructive',
    Icon: XCircle,
  },
  info: {
    box: 'border-primary/40',
    icon: 'text-primary',
    Icon: Info,
  },
};

/** Notifications d'action, en haut et au centre de l'écran. */
export function Toaster() {
  const toasts = useToasts();

  return (
    <div
      // Above dialogs (z-50); the container ignores clicks, only toasts take them.
      className="pointer-events-none fixed inset-x-0 top-4 z-[100] flex flex-col items-center gap-2 px-4"
      aria-live="polite"
    >
      {toasts.map((t) => {
        const { box, icon, Icon } = STYLE[t.kind];
        return (
          <div
            key={t.id}
            role={t.kind === 'error' ? 'alert' : 'status'}
            className={cn(
              'pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-lg border bg-card px-4 py-3 text-sm text-card-foreground shadow-lg',
              'animate-in fade-in-0 slide-in-from-top-4 duration-200',
              box,
            )}
          >
            <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', icon)} aria-hidden />
            <p className="flex-1 break-words">{t.message}</p>
            <button
              type="button"
              onClick={() => toast.dismiss(t.id)}
              aria-label="Fermer la notification"
              className="shrink-0 text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
