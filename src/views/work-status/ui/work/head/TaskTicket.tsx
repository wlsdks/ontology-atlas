import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { useTickets } from '@/shared/lib/tickets/use-tickets';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { FOCUS_CLASS } from '../work-classes';

/** The way to the ticket of a task, among those `shown` in Tickets: a task of another project has none there. */
export function TaskTicket({ task, shown }: { task: StartedTask; shown: string | null }) {
  const t = useTranslations('workStatus.startWork.start');
  const { value: list } = useTickets(shown, null);
  const rows = list?.kind === 'read' ? list.rows : [];
  const ticket = rows.flatMap((read) => (read.kind === 'ticket' ? [read.row] : [])).find((row) => row.task === task.id);
  if (!ticket) return null;
  return (
    <Link
      to="/$locale/tickets/"
      search={{ ticket: ticket.number }}
      data-testid="work-ticket"
      aria-label={t('ticket', { ticket: ticket.number })}
      title={ticket.title}
      className={cn('motion-swap-in flex h-7 flex-none items-center gap-1.5 rounded-chip px-2 text-body leading-body tabular-nums text-[color:var(--color-text-secondary)] transition-colors hover:bg-[color:var(--color-overlay-1)] hover:text-[color:var(--color-text-primary)]', FOCUS_CLASS)}
    >
      <AtlasIcon name="ticket" size={ICON_SIZE.sm} />
      {ticket.number}
    </Link>
  );
}
