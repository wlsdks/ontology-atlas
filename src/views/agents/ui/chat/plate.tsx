import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { AcpRuntimeStatus } from '@/shared/lib/agent-chat/tauri-acp';
import { cn } from '@/shared/lib/cn';
import { useDelayedVisible } from '@/shared/lib/render-timing/use-presence';
import { MakerMark } from '@/shared/ui/marks/service-marks/vendor-mark';

import { markOf } from '../agent-actions';

/**
 * The columns every plate and the line of heads above share: who the agent is, its account, the two limits, and the
 * dots at the edge. The narrower values hold on a narrower page; all stand on the same text edge as the page's tabs.
 */
export const COLUMNS =
  'grid grid-cols-[9.5rem_10.75rem_minmax(0,1fr)_minmax(0,1fr)_1rem] gap-x-6 px-6 @max-[40rem]/page:grid-cols-[9rem_6.5rem_minmax(0,1fr)_minmax(0,1fr)_1rem] @max-[40rem]/page:gap-x-3 @wide/page:grid-cols-[13rem_14.5rem_minmax(0,1fr)_minmax(0,1fr)_1.5rem] @wide/page:gap-x-10';
/** `dense` is a plate of many accounts, `short` one no row of which has a figure. */
const ROW_HEIGHT = { tall: 'min-h-22 @wide/page:min-h-26', dense: 'min-h-22', short: 'min-h-16 @wide/page:min-h-18' } as const;
/** The same height for the line itself, while a sentence stands under it. */
const ROW_WITH_MORE = { tall: 'grid-rows-[5.5rem_auto] @wide/page:grid-rows-[6.5rem_auto]', dense: 'grid-rows-[5.5rem_auto]', short: 'grid-rows-[4rem_auto] @wide/page:grid-rows-[4.5rem_auto]' } as const;
export type PlateHeight = keyof typeof ROW_HEIGHT;

export function ColumnHeads({ id, choosing, figures }: {
  /** Names the accounts to choose from. */
  id: string;
  /** More than one account: the column then says what choosing one does. */
  choosing: boolean;
  /** Some row shows how much is used. */
  figures: boolean;
}) {
  const t = useTranslations('agents.accounts.column');
  return (
    <div data-testid="agents-column-heads" className={cn(COLUMNS, 'text-body leading-body text-[color:var(--color-text-tertiary)]')}>
      <span id={id} className="col-start-2 text-[color:var(--color-text-secondary)]">{t(choosing ? 'newTasks' : 'account')}</span>
      {figures ? (
        <>
          <span>{t('fiveHour')}</span>
          <span>{t('weekly')}</span>
        </>
      ) : null}
    </div>
  );
}

/** One agent on one raised surface: its name at the left, beside its accounts, and its chat below both. */
export function AgentPlate({ runtime, name, under, height, below = false, children, ...data }: {
  runtime: AcpRuntimeStatus;
  name: string;
  /** A press under the name. */
  under?: ReactNode;
  height: PlateHeight;
  /** A line stands above the first row, and the name beside the row. */
  below?: boolean;
  children: ReactNode;
  [data: `data-${string}`]: string;
}) {
  return (
    <section aria-label={name} {...data} className={cn(COLUMNS, 'rounded-panel bg-[color:var(--color-elevated)] pt-2')}>
      <div className={cn('col-start-1 flex min-w-0 items-center gap-3', below ? 'row-start-2' : 'row-start-1', ROW_HEIGHT[height])}>
        <MakerMark src={markOf(runtime, null).icon} />
        <div className="grid min-w-0 justify-items-start gap-0.5">
          <h2 className="max-w-full truncate text-display leading-display font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">{name}</h2>
          {under}
        </div>
      </div>
      {children}
    </section>
  );
}

/** A row beside the agent's name; the line between two starts at their own text. */
export function PlateRow({ children, height, first = false, more = false, ...data }: { children: ReactNode; height: PlateHeight; first?: boolean; more?: boolean; [data: `data-${string}`]: string | undefined }) {
  return (
    <div {...data} className={cn('col-span-4 col-start-2 grid grid-cols-subgrid items-center @max-fold/page:py-3', ROW_HEIGHT[height], more && ROW_WITH_MORE[height], more && '@max-fold/page:grid-rows-[auto_auto]', !first && 'border-t border-[color:var(--color-divider)]')}>
      {children}
    </div>
  );
}

/** A command, a path or a key's name inside a sentence. */
export function Code({ children }: { children: ReactNode }) {
  return <code className="font-mono text-label text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">{children}</code>;
}

/** What stands in the place of the two figures: a sentence, and the press that answers it on the figures' right edge. */
export function RowSays({ children, press }: { children?: ReactNode; press?: ReactNode }) {
  return (
    <div className="col-span-2 flex min-w-0 items-center justify-between gap-6 text-body leading-body text-[color:var(--color-text-tertiary)]">
      <p className="min-w-0 break-keep">{children}</p>
      {press ? <div className="flex shrink-0 items-center gap-6">{press}</div> : null}
    </div>
  );
}

/** A plain row beside the agent's name: what holds, and what there is to say or do about it. */
export function StateRow({ title, says, press, menu, tall = false, ...data }: { title: ReactNode; says?: ReactNode; press?: ReactNode; menu?: ReactNode; tall?: boolean; [data: `data-${string}`]: string }) {
  return (
    <PlateRow first height={tall ? 'tall' : 'short'} {...data}>
      <p className="min-w-0 break-keep @max-fold/page:[overflow-wrap:anywhere] text-body leading-body font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">{title}</p>
      <RowSays press={press}>{says}</RowSays>
      <div className="justify-self-end">{menu}</div>
    </PlateRow>
  );
}

/** The chat of an agent, across its whole plate. What a press unfolds stands below, on the sentence's edge. */
export function ChatRow({ says, press, menu, children, ...data }: { says: ReactNode; press?: ReactNode; menu?: ReactNode; children?: ReactNode; [data: `data-${string}`]: string }) {
  const t = useTranslations('agents.accounts');
  return (
    <div {...data} className="col-span-full grid grid-cols-subgrid items-start border-t border-[color:var(--color-divider)] text-body leading-body text-[color:var(--color-text-secondary)]">
      <h3 className="flex min-h-14 items-center font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">{t('chatRow')}</h3>
      <div className="col-span-3 flex min-h-14 min-w-0 items-center justify-between gap-6 py-2">
        <div className="min-w-0 flex-1 break-keep">{says}</div>
        {press ? <div className="flex shrink-0 items-center gap-6">{press}</div> : null}
      </div>
      <div className="flex min-h-14 items-center justify-self-end">{menu}</div>
      {children ? <div className="col-span-3 col-start-2 grid min-w-0 gap-3 pb-4">{children}</div> : null}
    </div>
  );
}

/** Said while the computer is asked, and only once that takes long enough to notice. */
export function Asking({ children }: { children: ReactNode }) {
  const shown = useDelayedVisible(true, 200);
  return <span role="status" className="text-[color:var(--color-text-tertiary)]">{shown ? children : null}</span>;
}

/** What an agent that is not here yet needs, one under each column. */
export function NeedsRow({ items }: { items: readonly { name: string; state: string; here: boolean }[] }) {
  const t = useTranslations('agents.chat');
  return (
    <div data-testid="agents-needs" className="col-span-full grid grid-cols-subgrid border-t border-[color:var(--color-divider)] py-4 text-body leading-body">
      <h3 className="font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">{t('needs')}</h3>
      {items.map((item) => (
        <p key={item.name} className="grid min-w-0 content-start gap-0.5 break-keep">
          <span className="font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">{item.name}</span>
          <span className={item.here ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-tertiary)]'}>{item.state}</span>
        </p>
      ))}
    </div>
  );
}
