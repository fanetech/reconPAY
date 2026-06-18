import type { ServiceStatus } from '@/lib/api';

const STYLES: Record<ServiceStatus, string> = {
  ok: 'bg-green-500/15 text-green-400 border-green-500/30',
  degraded: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
  down: 'bg-red-500/15 text-red-400 border-red-500/30',
};

const LABELS: Record<ServiceStatus, string> = {
  ok: 'OK',
  degraded: 'Dégradé',
  down: 'Hors service',
};

export function StatusBadge({ status }: { status: ServiceStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${STYLES[status]}`}
    >
      {LABELS[status]}
    </span>
  );
}
