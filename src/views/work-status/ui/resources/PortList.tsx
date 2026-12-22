import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { ServerStop } from '@/shared/lib/work-status/tauri-work-status';
import { Button, LiveAnnouncer } from '@/shared/ui';

import type { MonitorSession } from '../../model/monitor-view';
import { sessionColour } from '../bar/session-colour';
import { SessionTile } from '../SessionTile';
import { useFrozen } from '../sessions/use-frozen';
import { withKeptLines, type PortLine } from './port-lines';
import { PortSocket } from './PortSocket';
import { gigabytes, RESOURCE_FORM, type ResourceSize } from './resource-form';
import { runningCommandOf } from './running-command';
import { SMALL_BUTTON_CLASS } from './small-button';
import { askToStop, leaveQuestion, standingOutcome, useStopRun, type StopAnswer } from './stop-run';
import { StopQuestion } from './StopQuestion';

function useOutcomeWords() {
  const t = useTranslations('workStatus.act');
  return ({ question }: StopAnswer, outcome: ServerStop): string => {
    const values = { port: String(question.line.port), number: question.sessionNumber };
    if (outcome.status === 'changed') return t('changed');
    if (outcome.status !== 'stopped') return t(`devServer.${outcome.status}`, values);
    return outcome.memoryBytes === null ? t('devServer.stopped', values) : t('devServer.result', { ...values, memory: `${gigabytes(outcome.memoryBytes).toFixed(1)} GB` });
  };
}

interface Outcome {
  outcome: ServerStop;
  words: string;
}

const PORT_CLASS = 'w-18 flex-none font-mono text-title leading-title font-[var(--font-weight-emphasis)] tabular-nums';

function LineWords({ line, outcome, stopping, short }: { line: PortLine; outcome: Outcome | null; stopping: boolean; short: boolean }) {
  const t = useTranslations('workStatus');
  const port = <span className={cn(PORT_CLASS, line.session ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>:{line.port}</span>;
  if (stopping) return <>{port}<span className="min-w-0 flex-1 truncate">{t('act.devServer.stopping')}</span></>;
  if (outcome) {
    const words = <span data-testid="monitor-stop-outcome" data-status={outcome.outcome.status} className="min-w-0 flex-1 text-[color:var(--color-text-primary)]">{outcome.words}</span>;
    if (outcome.outcome.status !== 'changed') return words;
    // Its sentence names no port; a narrow row has no room for the port's column beside it.
    return short ? <p className="min-w-0 flex-1 text-label leading-label"><span className="mr-1.5 font-mono">:{line.port}</span>{words}</p> : <>{port}{words}</>;
  }
  if (line.session === null) return <>{port}<span className="min-w-0 flex-1 truncate" title={line.name ?? undefined}>{line.name ?? t(`load.tool.${line.tool}`)}</span></>;
  return (
    <>
      {port}
      <span className="flex-none">{t(`load.tool.${line.tool}`)}</span>
      <SessionTile number={line.session.number} hue={line.session.hue} />
      <span className={cn('min-w-0 flex-1 truncate', short ? 'sr-only' : '-ml-1')} title={line.session.name}>{line.session.name}</span>
    </>
  );
}

/** Who listens on which port, a session's first; the one place of Monitor that ends something. */
export function PortList({ root, lines, notRead, size, selected, focusPort, offersStand, dim, nowMs }: {
  root: string;
  /** `null`: no list in this sample, which `notRead` says. */
  lines: readonly PortLine[] | null;
  notRead: string;
  size: ResourceSize;
  selected: MonitorSession | null;
  /** The port pressed in the toolbar. */
  focusPort: number | null;
  /** The offers in `lines` can still be taken up. */
  offersStand: boolean;
  /** The rows are from an earlier sample; a stop still answers for the server as it is now. */
  dim: boolean;
  nowMs: number;
}) {
  const t = useTranslations('workStatus');
  const wordsOf = useOutcomeWords();
  const run = useStopRun(root);
  const form = RESOURCE_FORM[size];
  const open = run.asked ?? run.stopping;
  // Its offer is gone, so a yes to it could only be answered with "changed".
  const outlived = run.asked !== null && !offersStand;
  useEffect(() => {
    if (outlived) leaveQuestion();
  }, [outlived]);
  // While a question or a stop stands, no row comes or goes under the hand. The open row grows downward
  // to hold its question, so only the rows below it make room.
  const [held] = useFrozen(lines, open !== null);
  const standing = new Map<string, Outcome>();
  const kept = open ? [open.line] : [];
  for (const answer of run.answers) {
    const now = lines?.find(line => line.key === answer.question.line.key) ?? null;
    const outcome = standingOutcome(answer, now, nowMs);
    if (!outcome) continue;
    standing.set(answer.question.line.key, { outcome, words: wordsOf(answer, outcome) });
    kept.push(answer.question.line);
  }
  const present = new Map(lines?.map(line => [line.key, line]));
  const shown = held && withKeptLines(held, kept).map(line => (open?.line.key === line.key ? open.line : line));
  const said = run.answers.findLast(answer => standing.has(answer.question.line.key));

  const list = useRef<HTMLElement>(null);
  const rowOf = (key: string) => list.current?.querySelector<HTMLElement>(`[data-port-line="${CSS.escape(key)}"]`) ?? null;
  // A question that closes without a yes gives the keyboard back to the button that opened it, once
  // that button can be pressed: a page that was hidden waits for its next sample.
  const askedKey = run.asked?.line.key ?? null;
  const returnTo = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (askedKey !== null || run.stopping !== null) {
      returnTo.current = askedKey;
      return;
    }
    if (returnTo.current === null) return;
    const row = rowOf(returnTo.current);
    const button = row?.querySelector<HTMLButtonElement>('button:not(:disabled)');
    const personMovedOn = document.activeElement !== row && document.activeElement !== document.body;
    if (!personMovedOn) (button ?? row)?.focus({ preventScroll: true });
    if (personMovedOn || button || offersStand) returnTo.current = null;
  });

  const arrivedAt = useRef<number | null>(null);
  const arrives = shown?.find(line => line.port === focusPort)?.key ?? null;
  useLayoutEffect(() => {
    if (arrives === null || arrivedAt.current === focusPort) return;
    arrivedAt.current = focusPort;
    const row = rowOf(arrives);
    row?.scrollIntoView({ block: 'nearest' });
    row?.focus({ preventScroll: true });
  });

  // The pressed button is gone while the server stops, so its row keeps the keyboard; what the answer
  // was decides where it goes next, unless the person has moved on.
  const stoppingKey = run.stopping?.line.key ?? null;
  const lastStopping = useRef<string | null>(null);
  const answered = run.answers.at(-1);
  useLayoutEffect(() => {
    const before = lastStopping.current;
    lastStopping.current = stoppingKey;
    if (stoppingKey !== null && before === null) rowOf(stoppingKey)?.focus({ preventScroll: true });
    if (before === null || stoppingKey !== null || answered?.question.line.key !== before || answered.outcome.status !== 'stopped') return;
    const row = rowOf(before);
    if (document.activeElement !== row && document.activeElement !== document.body) return;
    const rows = [...(list.current?.querySelectorAll<HTMLElement>('[data-port-line]') ?? [])];
    const place = row ? rows.indexOf(row) : -1;
    const next = rows.slice(place + 1).concat(rows.slice(0, Math.max(0, place)).reverse()).find(each => !each.querySelector('[data-status="stopped"]'));
    (next ?? list.current?.querySelector<HTMLElement>('h2'))?.focus({ preventScroll: true });
  });
  const takesFocus = useCallback(() => {
    const active = document.activeElement;
    return active === null || active === document.body || Boolean(list.current?.contains(active));
  }, []);

  return (
    <section ref={list} data-testid="monitor-ports" aria-label={t('resources.ports')} className="-ml-2 self-start flex-none rounded-panel bg-[color:var(--color-elevated)] px-4 pb-2 pt-3.5 text-body leading-body" style={{ width: form.ports }}>
      <h2 tabIndex={-1} className="mb-3 text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]">
        {t('resources.ports')}
        {shown ? <span className="ml-2 text-body font-normal tabular-nums text-[color:var(--color-text-tertiary)]">{shown.length}</span> : null}
      </h2>
      {shown === null || shown.length === 0 ? <p className="pb-3 text-[color:var(--color-text-tertiary)]">{shown === null ? notRead : t('resources.noPorts')}</p> : null}
      <ul>
        {shown?.map(line => {
          const { session } = line;
          const outcome = standing.get(line.key) ?? null;
          const stopping = run.stopping?.line.key === line.key;
          const ended = outcome?.outcome.status === 'stopped';
          const now = present.get(line.key);
          const offer = ended ? null : (now?.offer ?? null);
          return (
            <li key={line.key} tabIndex={-1} data-testid="monitor-port" data-port-line={line.key} data-port={line.port} data-marked={(session !== null && session.key === selected?.key) || undefined}
              className={cn('-mx-3 flex items-center gap-3 rounded-card px-3 py-2.5 text-[color:var(--color-text-secondary)] outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]', session !== null && session.key === selected?.key && 'bg-[color:var(--color-overlay-2)]', dim && '[&>:not(button,[role=group])]:opacity-55')}
              style={{ minHeight: form.portRow }}>
              <PortSocket colour={session && !ended ? sessionColour(session.hue) : 'var(--work-unheld)'} />
              {run.asked?.line.key === line.key ? (
                <StopQuestion question={run.asked} short={size === 's'} takesFocus={takesFocus} />
              ) : (
                <>
                  <LineWords line={line} outcome={outcome} stopping={stopping} short={size === 's'} />
                  {session && (offer || stopping) ? (
                    <Button size="sm" variant="ghost" data-testid="monitor-stop-server" aria-label={`${t('act.devServer.button')} :${line.port}`} disabled={run.stopping !== null || !offersStand} className={cn('ml-auto flex-none', SMALL_BUTTON_CLASS)}
                      onClick={() => {
                        if (offer && now) askToStop(root, { line: now, offer, sessionNumber: session.number, step: runningCommandOf(session), notStopped: false });
                      }}>
                      {t('act.devServer.button')}
                    </Button>
                  ) : null}
                </>
              )}
            </li>
          );
        })}
      </ul>
      <LiveAnnouncer message={said ? standing.get(said.question.line.key)!.words : ''} />
    </section>
  );
}
