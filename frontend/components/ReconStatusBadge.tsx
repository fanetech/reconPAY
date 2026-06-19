import { statusLabel } from '@/lib/format';
import type { ReconStatus } from '@/lib/api';

const STYLES: Record<ReconStatus, string> = {
  MATCHED: 'bg-green-500/15 text-green-400 border-green-500/30',
  PENDING: 'bg-neutral-500/15 text-neutral-300 border-neutral-500/30',
  DISCREPANCY: 'bg-red-500/15 text-red-400 border-red-500/30',
};

export function ReconStatusBadge({ status }: { status: ReconStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${STYLES[status]}`}
    >
      {statusLabel(status)}
    </span>
  );
}
