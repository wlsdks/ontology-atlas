import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { MiddleCut } from '@/shared/ui/middle-cut-name/middle-cut-name';
import { SessionTile, type CheckKind, type CheckOutcome, type EndedCheck, type SessionFacts } from '@/widgets/work-monitor';

import type { Ended } from '../../model/checks';
import { clockMinute } from '../../model/clock';
import { QUIET, rowClass } from '../frame/Box';
import { OutcomeMark } from '../frame/OutcomeMark';
import { EMPHASIS, FOCUS } from '../overview/cells';
import { useSince } from '../overview/SessionRows';

const SAYS = 'flex min-w-0 items-center gap-2.5 whitespace-nowrap text-body leading-body text-[color:var(--color-text-secondary)] [grid-area:lane]';
/** Of a file's path, what never gives way. */
const FILE_END = 22;

/** How a check ended: a word with a sign, so that no colour says it alone. */
export function Outcome({ outcome }: { outcome: CheckOutcome }) {
  const own = useTranslations('thisComputer.checks.outcome');
  return (
    <span data-testid="check-outcome" className={cn('flex items-center gap-1.75 whitespace-nowrap', outcome === 'failed' && 'text-[color:var(--color-danger-text-strong)]')}>
      {outcome === 'passed' || outcome === 'failed' ? <OutcomeMark outcome={outcome} className="size-3.5" /> : null}
      {own(outcome)}
    </span>
  );
}

/** What a session does now: it waits for a person, it is quiet, it works. */
export function SessionNow({ of: { session: { agent }, quietSinceMs }, nowMs }: { of: SessionFacts; nowMs: number }) {
  const t = useTranslations('workStatus');
  const own = useTranslations('thisComputer');
  const since = useSince();
  if (agent.group === 'needsYou') return <span className="text-[color:var(--color-status-warning)]">{t('timeline.wait')}</span>;
  if (quietSinceMs === null && (agent.group === 'finished' || agent.group === 'idle')) return <span>{t('group.idle')}</span>;
  return <span>{quietSinceMs === null ? t('group.working') : own('quietFor', { age: since(quietSinceMs, nowMs) })}</span>;
}

export const Says = ({ children }: { children: ReactNode }) => <span className={SAYS}>{children}</span>;

export function ChangedFiles({ files }: { files: Ended['changed'] }) {
  const own = useTranslations('thisComputer.glance');
  return (
    <>
      <span title={files[0]} className="flex min-w-0 font-terminal text-code leading-label"><MiddleCut name={files[0]!} keepEnd={FILE_END} wholeUpTo={FILE_END + 8} /></span>
      {files.length > 1 ? <span className="flex-none text-[color:var(--color-text-tertiary)]">{own('andMore', { count: files.length - 1 })}</span> : null}
    </>
  );
}

export const EndedAt = ({ check: { endedAtMs } }: { check: EndedCheck }) => <>{clockMinute(endedAtMs)}</>;

interface CheckRowProps {
  /** Of its glide: a row that only changes its box goes there, one of another group fades in. */
  glide: string;
  group: 'live' | 'rest';
  of: SessionFacts;
  kind?: CheckKind;
  /** Under the name, or in its place where every row is of one session. */
  command?: string;
  isCommandName?: boolean;
  state?: ReactNode;
  time?: ReactNode;
  isTimeStrong?: boolean;
  isDim: boolean;
  isOpen: boolean;
  isStop: boolean;
  onOpen: (session: string) => void;
  testId: string;
  /** In the area of the lane. */
  children?: ReactNode;
}

/** The keyboard has one stop for all rows; the arrows walk along them. */
function walk(event: React.KeyboardEvent<HTMLElement>) {
  const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
  if (step === 0) return;
  const rows = [...event.currentTarget.closest('[data-check-list]')!.querySelectorAll<HTMLElement>('[data-check-row]')];
  event.preventDefault();
  rows[rows.indexOf(event.currentTarget) + step]?.focus();
}

/** One check, or one session with its last. */
export function CheckRow({ glide, group, of: { session }, kind, command, isCommandName = false, state, time, isTimeStrong = false, isDim, isOpen, isStop, onOpen, testId, children }: CheckRowProps) {
  const own = useTranslations('thisComputer');
  const kindName = kind === undefined ? '' : own(`kind.${kind}`);
  return (
    <li data-glide={glide} data-glide-group={group} data-testid={testId} className={rowClass({ isOpen, canPress: true })}>
      <button type="button" data-check-row={session.key} tabIndex={isStop ? 0 : -1} aria-current={isOpen || undefined} onClick={() => onOpen(session.key)} onKeyDown={walk}
        aria-label={[own('glance.numbered', { number: session.number }), session.name, kindName].filter(Boolean).join(' ')} className={cn('!absolute inset-x-1.25 inset-y-px rounded-card', FOCUS)} />
      <div className={cn('check-columns pointer-events-none h-full', isDim && 'opacity-(--opacity-stale)')}>
        <span className="flex [grid-area:sign]"><SessionTile number={session.number} hue={session.hue} size={20} /></span>
        <span className={cn('flex min-w-0 flex-col pr-2 [grid-area:name]', kind === undefined ? '@max-[860px]/list:row-span-2' : '@max-[860px]/list:self-end')}>
          {isCommandName ? <span title={command} className="truncate font-terminal text-code leading-body-lg text-[color:var(--color-text-primary)]">{command}</span> : (
            <>
              <span title={session.name} className={cn('truncate text-body-lg leading-body-lg text-[color:var(--color-text-primary)]', EMPHASIS)}>{session.name}</span>
              {command === undefined ? null : <span title={command} className="truncate font-terminal text-code leading-label text-[color:var(--color-text-tertiary)] @max-[860px]/list:hidden">{command}</span>}
            </>
          )}
        </span>
        <span className="truncate text-body leading-body text-[color:var(--color-text-secondary)] [grid-area:kind] @max-[860px]/list:self-start @max-[860px]/list:leading-label">{kindName}</span>
        <span className={cn('min-w-0 whitespace-nowrap [grid-area:state]', QUIET)}>{state}</span>
        <span className={cn('whitespace-nowrap text-right text-body-lg leading-body-lg [grid-area:time]', isTimeStrong ? cn(EMPHASIS, 'text-[color:var(--color-text-primary)]') : 'text-[color:var(--color-text-secondary)]')}>{time}</span>
        {children}
      </div>
    </li>
  );
}
