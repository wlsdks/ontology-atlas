import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useFailureLookup } from '@/shared/lib/failures/use-failure-sentence';
import type { ServerStop } from '@/shared/lib/work-status/tauri-work-status';
import { Button, LiveAnnouncer } from '@/shared/ui';

import type { Monitor, MonitorSession } from '../../model/monitor-view';
import { sessionColour } from '../bar/session-colour';
import { SessionTile } from '../SessionTile';
import { useFrozen } from '../sessions/use-frozen';
import { FolderName, ScriptName } from './ServerNames';
import { portsText, withKeptLines, type PortLine } from './port-lines';
import { extraHeight, isLowRow, PORT_LINE, portRowHeight, SHOWN_PORTS } from './port-row-height';
import { PortSocket } from './PortSocket';
import { memoryText, RESOURCE_FORM, type ResourceSize } from './resource-form';
import { runningCommandOf } from './running-command';
import { SMALL_BUTTON_CLASS } from './small-button';
import { askToStop, ENDED, hasEnded, leaveQuestion, standingOutcome, useStopRun, type StopAnswer } from './stop-run';
import { StopQuestion } from './StopQuestion';
import { useOpenFor } from './use-open-for';

const OUTCOME_WORDS = { 'still-running': 'stillRunning', again: 'again', 'port-held': 'portHeld', 'ended-unchecked': 'endedUnchecked', unknown: 'sentUnchecked' } as const;
const ENDED_ROW = ENDED.map(kind => `[data-status="${kind}"]`).join(', ');

function useOutcomeWords() {
  const t = useTranslations('workStatus.act');
  const failure = useFailureLookup();
  return ({ question }: StopAnswer, outcome: ServerStop): string => {
    const values = { port: portsText('ports' in outcome ? outcome : question.line), number: question.sessionNumber };
    if (outcome.kind === 'not-stopped') return failure(outcome.code === 'target-changed' ? 'server-changed' : outcome.code) ?? t('devServer.notStopped', values);
    if (outcome.kind !== 'stopped' && outcome.kind !== 'port-closed') return t(`devServer.${OUTCOME_WORDS[outcome.kind]}`, values);
    const memory = memoryText(outcome.memoryBytes);
    if (outcome.kind === 'stopped') return memory ? t('devServer.result', { ...values, memory }) : t('devServer.stopped', values);
    return memory ? t('devServer.portClosedHolds', { ...values, memory }) : t('devServer.portClosed', values);
  };
}

interface Outcome {
  outcome: ServerStop;
  words: string;
}

/** Its port numbers, one under another. */
function PortNumbers({ ports, low }: { ports: readonly number[]; low: boolean }) {
  const t = useTranslations('workStatus.resources');
  const shown = ports.slice(0, SHOWN_PORTS);
  const more = ports.slice(SHOWN_PORTS).map(port => `:${port}`).join(' ');
  return (
    <span className={cn('flex w-15.5 flex-none flex-col font-mono font-[var(--font-weight-emphasis)] tabular-nums text-[color:var(--color-text-primary)]', low && ports.length > 1 ? 'text-body-lg' : 'text-title')}>
      {shown.map(port => <span key={port} style={{ lineHeight: `${PORT_LINE}px` }}>:{port}</span>)}
      {more ? (
        <span title={more} data-testid="monitor-more-ports" className="pl-0.5 font-sans text-label font-normal text-[color:var(--color-text-secondary)]" style={{ lineHeight: `${PORT_LINE}px` }}>
          <span aria-hidden>{t('morePorts', { count: ports.length - SHOWN_PORTS })}</span>
          <span className="sr-only">{more}</span>
        </span>
      ) : null}
    </span>
  );
}

/** What the program is, then in which folder it runs, for whom and for how long. */
function ServerWords({ line, size, nowMs }: { line: PortLine; size: ResourceSize; nowMs: number }) {
  const t = useTranslations('workStatus');
  const openFor = useOpenFor();
  const short = size === 's';
  const { session, holder, script, processes, folder, startedAtMs } = line;
  const what = line.name ?? t(`load.tool.${line.tool}`);
  const whose = {
    session: null,
    outsideAgent: t(short ? 'resources.outsideAgentShort' : 'resources.outsideAgent'),
    agent: t('tool.unknown'),
    macos: t('resources.macos'),
    outside: t('resources.outside'),
  }[holder];
  return (
    <div className="min-w-0 flex-1">
      <p className={cn('flex items-baseline font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]', short ? 'gap-1.5' : 'gap-2.5')}>
        {script ? <ScriptName script={script} className="font-mono" /> : <span title={what} className="truncate">{what}</span>}
        {processes > 1 ? <span className="ml-auto flex-none text-label font-normal leading-label text-[color:var(--color-text-tertiary)]">{t('resources.processes', { count: processes })}</span> : null}
      </p>
      <p className={cn('flex h-4.5 items-center text-label leading-label text-[color:var(--color-text-tertiary)]', short ? 'gap-2' : 'gap-2.5')}>
        {folder ? <FolderName folder={folder} className="font-mono text-[color:var(--color-text-secondary)]" /> : null}
        {session ? (
          <span className="flex flex-none items-center gap-1.5 text-[color:var(--color-text-secondary)]">
            <SessionTile number={session.number} hue={session.hue} size={16} />
            <span title={session.name} className={short ? 'sr-only' : cn('truncate', size === 'w' ? 'max-w-60' : 'max-w-27')}>{session.name}</span>
          </span>
        ) : <span className="flex-none">{whose}</span>}
        {startedAtMs === null ? null : <span className="ml-auto flex-none tabular-nums">{openFor(startedAtMs, nowMs)}</span>}
      </p>
    </div>
  );
}

function LineWords({ line, outcome, stopping, size, low, nowMs }: { line: PortLine; outcome: Outcome | null; stopping: boolean; size: ResourceSize; low: boolean; nowMs: number }) {
  const t = useTranslations('workStatus');
  const ports = <PortNumbers ports={line.ports} low={low} />;
  if (stopping) return <>{ports}<span className="min-w-0 flex-1 truncate">{t('act.devServer.stopping')}</span></>;
  if (outcome) {
    const words = <span data-testid="monitor-stop-outcome" data-status={outcome.outcome.kind} className="min-w-0 flex-1 text-[color:var(--color-text-primary)]">{outcome.words}</span>;
    if (outcome.outcome.kind !== 'not-stopped') return words;
    // Its sentence names no port; a narrow row has no room for the ports' column beside it.
    return size === 's' ? <p className="min-w-0 flex-1 text-label leading-label"><span className="mr-1.5 font-mono">:{portsText(line)}</span>{words}</p> : <>{ports}{words}</>;
  }
  return <>{ports}<ServerWords line={line} size={size} nowMs={nowMs} /></>;
}

/** Px of the panel around its rows: the heading above, the air below, and what is left under it. */
const AROUND_ROWS = 68;

/** Px a question keeps above and below it, in every row but a low one. */
const QUESTION_AIR = 10;

/** The height left for the rows between the panel's top and the end of the page around it. */
function useRoomForRows(list: RefObject<HTMLElement | null>): number {
  const [room, setRoom] = useState(Number.POSITIVE_INFINITY);
  useEffect(() => {
    const page = list.current?.closest('[data-testid="monitor-resources"]');
    if (!page || typeof ResizeObserver === 'undefined') return;
    const resized = new ResizeObserver(() => {
      if (!list.current) return;
      const top = list.current.getBoundingClientRect().top - page.getBoundingClientRect().top + page.scrollTop;
      setRoom(Math.floor(page.clientHeight - top - AROUND_ROWS));
    });
    resized.observe(page);
    // What stands above the panel moves its top. Its column does not tell: the programs beside it hold its height.
    for (const part of [...page.children, list.current?.previousElementSibling]) if (part) resized.observe(part);
    return () => resized.disconnect();
  }, [list]);
  return room;
}

/** Which programs listen on ports, a session's first; the one place of Monitor that ends something. */
export function PortList({ root, lines, begunAfterMs, notRead, size, selected, focusPort, offersStand, dim, nowMs }: {
  root: string;
  /** `null`: no list in this sample, which `notRead` says. */
  lines: readonly PortLine[] | null;
  /** The sample `lines` are from began no earlier. */
  begunAfterMs: number | null;
  notRead: string;
  size: ResourceSize;
  selected: MonitorSession | null;
  focusPort: Monitor['focusPort'];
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
    const outcome = standingOutcome(answer, now, begunAfterMs, nowMs);
    if (!outcome) continue;
    standing.set(answer.question.line.key, { outcome, words: wordsOf(answer, outcome) });
    kept.push(answer.question.line);
  }
  const present = new Map(lines?.map(line => [line.key, line]));
  const shown = held && withKeptLines(held, kept).map(line => (open?.line.key === line.key ? open.line : line));
  const said = run.answers.findLast(answer => standing.has(answer.question.line.key));

  const list = useRef<HTMLElement>(null);
  const rowHeight = portRowHeight(useRoomForRows(list), form.portRow, shown?.map(line => line.ports.length) ?? []);
  const low = isLowRow(rowHeight);
  const portCount = new Set(shown?.flatMap(line => line.ports)).size;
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

  const arrivedAt = useRef<Monitor['focusPort']>(null);
  const arrives = shown?.find(line => focusPort !== null && line.ports.includes(focusPort.port))?.key ?? null;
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
    if (before === null || stoppingKey !== null || answered?.question.line.key !== before || !hasEnded(answered.outcome)) return;
    const row = rowOf(before);
    if (document.activeElement !== row && document.activeElement !== document.body) return;
    const rows = [...(list.current?.querySelectorAll<HTMLElement>('[data-port-line]') ?? [])];
    const place = row ? rows.indexOf(row) : -1;
    const next = rows.slice(place + 1).concat(rows.slice(0, Math.max(0, place)).reverse()).find(each => !each.querySelector(ENDED_ROW));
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
        {shown ? <span className="ml-2 text-body font-normal tabular-nums text-[color:var(--color-text-tertiary)]">{portCount}</span> : null}
      </h2>
      {shown === null || shown.length === 0 ? <p className="pb-3 text-[color:var(--color-text-tertiary)]">{shown === null ? notRead : t('resources.noPorts')}</p> : null}
      <ul>
        {shown?.map(line => {
          const { session } = line;
          const outcome = standing.get(line.key) ?? null;
          const stopping = run.stopping?.line.key === line.key;
          const ended = outcome !== null && hasEnded(outcome.outcome);
          const now = present.get(line.key);
          const server = ended || outcome?.outcome.kind === 'port-closed' ? null : (now?.server ?? null);
          const asked = run.asked?.line.key === line.key ? run.asked : null;
          const tall = asked || outcome ? 0 : extraHeight(line.ports.length);
          const air = (rowHeight - 2 * PORT_LINE) / 2;
          return (
            <li key={line.key} tabIndex={-1} data-testid="monitor-port" data-port-line={line.key} data-port={line.ports[0]} data-marked={(session !== null && session.key === selected?.key) || undefined}
              className={cn('-mx-3 flex gap-3 rounded-card px-3 text-[color:var(--color-text-secondary)] outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]', tall > 0 ? 'items-start' : 'items-center', session !== null && session.key === selected?.key && 'bg-[color:var(--color-overlay-2)]', dim && '[&>:not(button,[role=group])]:opacity-55')}
              style={{ minHeight: rowHeight + extraHeight(line.ports.length), paddingBlock: tall > 0 ? air : asked && !low ? QUESTION_AIR : Math.min(QUESTION_AIR, air) }}>
              <PortSocket colour={session && !ended ? sessionColour(session.hue) : 'var(--work-unheld)'} />
              {asked ? (
                <StopQuestion question={asked} narrow={size === 's'} low={low} takesFocus={takesFocus} />
              ) : (
                <>
                  <LineWords line={line} outcome={outcome} stopping={stopping} size={size} low={low} nowMs={nowMs} />
                  {session && (server || stopping) ? (
                    <Button size="sm" variant="ghost" data-testid="monitor-stop-server" aria-label={`${t('act.devServer.button')} :${portsText(line)}`} disabled={run.stopping !== null || !offersStand} className={cn('ml-auto flex-none', SMALL_BUTTON_CLASS)}
                      onClick={() => {
                        if (server && now) askToStop(root, { line: now, server, sessionNumber: session.number, step: runningCommandOf(session), refused: null });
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
