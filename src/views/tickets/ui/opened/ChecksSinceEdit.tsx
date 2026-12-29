import { useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { TicketFile } from '@/shared/contract/tickets';
import { cn } from '@/shared/lib/cn';
import { useTimeout } from '@/shared/lib/scheduling/use-timeout';
import { TRAIL_WINDOW_MS } from '@/shared/lib/work-status/signals/step-trail';

import { commandOf, endedMs } from '../../model/activity/check-outcome';
import { checksSinceEdit, type CheckRow } from '../../model/activity/checks-since-edit';
import { fileName } from '../../model/place-size';
import type { StepOfTicket } from '../../model/steps-of-ticket';
import { CheckMark } from '../TicketMarks';
import { useSince } from '../use-since';

const SECONDARY = 'text-[color:var(--color-text-secondary)]';
const TERTIARY = 'text-[color:var(--color-text-tertiary)]';

const Ago = ({ says, atMs }: { says: 'passed' | 'failed' | 'outdatedWhy'; atMs: number }) => <>{useTranslations('tickets.checks')(says, { time: useSince(atMs) })}</>;

function Result({ row: { stands, run } }: { row: CheckRow }): ReactNode {
  const t = useTranslations('tickets.checks');
  if (stands === 'passed') return <Ago key={run.key} says="passed" atMs={endedMs(run)!} />;
  if (stands === 'failed') return <span className="text-[color:var(--color-danger-text)]"><Ago key={run.key} says="failed" atMs={endedMs(run)!} /></span>;
  if (stands === 'running') return t('running');
  return stands === 'outdated' ? <span className={SECONDARY}>{t('outdated')}</span> : <span className={TERTIARY}>{t('notKnown')}</span>;
}

function Check({ row }: { row: CheckRow }) {
  const t = useTranslations('tickets.checks');
  const { kind, stands, run } = row;
  const isOutdated = stands === 'outdated';
  const command = commandOf(run);
  return (
    <li data-check={kind} data-stands={stands} className="col-span-full grid min-h-11 grid-cols-subgrid items-center border-t border-[color:var(--color-border-soft)]">
      <CheckMark stands={stands} />
      <span className={cn('min-w-0 break-words text-body-lg leading-body-lg', isOutdated && SECONDARY)}>{t(`kind.${kind}`)}</span>
      {isOutdated ? <span className={cn('min-w-0 text-body leading-body', TERTIARY)}><Ago key={run.key} says="outdatedWhy" atMs={endedMs(run) ?? run.step.startedAtMs} /></span> : <code title={command} className={cn('min-w-0 truncate font-mono text-code leading-code [font-variant-ligatures:none]', SECONDARY)}>{command}</code>}
      <span className="text-right text-body leading-body tabular-nums"><Result row={row} /></span>
    </li>
  );
}

function Basis({ file, atMs }: { file: TicketFile; atMs: number }) {
  const t = useTranslations('tickets.checks');
  return <span title={file.path} className={cn('min-w-0 text-body leading-body', SECONDARY)}>{t.rich('basis', { time: useSince(atMs), file: () => <span className="break-all font-mono">{fileName(file.path)}</span> })}</span>;
}

/** Whether what stands there now was checked: a row for each kind of check, held against the last change of a file. */
export function ChecksSinceEdit({ files, steps }: { files: readonly TicketFile[]; steps: readonly StepOfTicket[] }) {
  const t = useTranslations('tickets.checks');
  const checks = checksSinceEdit(files, steps);
  if (checks === null) return null;
  const { edited, rows } = checks;
  return (
    <section aria-labelledby="ticket-checks" data-testid="ticket-checks" className="mt-7">
      <div className="mb-2.5 flex flex-wrap items-baseline gap-x-3">
        <h3 id="ticket-checks" className="text-title leading-title font-[var(--font-weight-emphasis)]">{t('title')}</h3>
        <Basis key={edited.atMs} {...edited} />
      </div>
      {rows.length > 0 ? (
        <ul className="grid grid-cols-[1.25rem_7.5rem_minmax(0,1fr)_auto] gap-x-2.5">{rows.map((row) => <Check key={row.kind} row={row} />)}</ul>
      ) : <NoCheck key={edited.atMs} editedMs={edited.atMs} />}
    </section>
  );
}

/** Steps are told for a quarter of an hour: a check since an earlier edit may have run before that. */
function NoCheck({ editedMs }: { editedMs: number }) {
  const t = useTranslations('tickets.checks');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const untoldAtMs = editedMs + TRAIL_WINDOW_MS;
  const isTold = nowMs < untoldAtMs;
  useTimeout(() => setNowMs(Date.now()), isTold ? { at: untoldAtMs } : null);
  return <p className={cn('flex min-h-11 items-center border-t border-[color:var(--color-border-soft)] text-body-lg leading-body-lg', SECONDARY)}>{t(isTold ? 'none' : 'noneLately')}</p>;
}
