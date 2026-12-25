import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useFailureLookup } from '@/shared/lib/failures/use-failure-sentence';
import type { ServerStop } from '@/shared/lib/work-status/tauri-work-status';
import { Button, buttonVariants, LiveAnnouncer } from '@/shared/ui';

import type { Monitor, MonitorSession } from '../../model/monitor-view';
import { useFrozen } from '../sessions/use-frozen';
import { AppCells } from './AppCells';
import { appPortsOf, isServer, portsText, withKeptLines, type PortLine } from './port-lines';
import { EMPTY_GROUND, memoryText, RESOURCE_FORM, type ResourceSize } from './resource-form';
import { runningCommandOf } from './running-command';
import { ServerBar, type SaidOfServer } from './ServerBar';
import { SMALL_BUTTON_CLASS } from './small-button';
import { askToStop, ENDED, hasEnded, leaveQuestion, standingOutcome, useStopRun, type StopAnswer } from './stop-run';
import { StopQuestion } from './StopQuestion';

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

/** Only a stop that sent nothing says so without a port. */
const saidOf = ({ outcome: { kind }, words }: Outcome): SaidOfServer => ({
  words: <p data-testid="monitor-stop-outcome" data-status={kind} className="break-keep text-[color:var(--color-text-primary)]">{words}</p>,
  hidesPorts: kind !== 'not-stopped',
});

/** The ground of a bar whose session is picked among the programs. */
const MARKED_GROUND = 'linear-gradient(var(--color-overlay-3), var(--color-overlay-3)), var(--color-elevated)';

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
  const open = run.asked ?? run.stopping;
  // Its offer is gone, so a yes to it could only be answered with "changed".
  const outlived = run.asked !== null && !offersStand;
  useEffect(() => {
    if (outlived) leaveQuestion();
  }, [outlived]);
  // While a question or a stop stands, no row comes or goes under the hand.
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
  const servers = shown?.filter(isServer) ?? [];
  const apps = shown ? appPortsOf(shown) : [];
  const said = run.answers.findLast(answer => standing.has(answer.question.line.key));

  const list = useRef<HTMLElement>(null);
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
  const arrives = [...servers, ...apps].find(({ ports }) => focusPort !== null && ports.includes(focusPort.port))?.key ?? null;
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

  const stopLabel = t('act.devServer.button');
  return (
    <section ref={list} data-testid="monitor-ports" aria-label={t('resources.ports')} className="flex-none self-start text-body leading-body peer-empty:pt-3.5" style={{ width: RESOURCE_FORM[size].ports }}>
      <h2 tabIndex={-1} className="mb-2 text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]">
        {t('resources.ports')}
        {shown ? <span className="ml-2 text-body font-normal tabular-nums text-[color:var(--color-text-tertiary)]">{portCount}</span> : null}
      </h2>
      {shown === null || shown.length === 0 ? <p className="text-[color:var(--color-text-tertiary)]">{shown === null ? notRead : t('resources.noPorts')}</p> : null}
      {servers.length > 0 ? (
        <ul className="grid gap-1">
          {servers.map(line => {
            const { session } = line;
            const outcome = standing.get(line.key) ?? null;
            const stopping = run.stopping?.line.key === line.key;
            const now = present.get(line.key);
            const server = outcome !== null && (hasEnded(outcome.outcome) || outcome.outcome.kind === 'port-closed') ? null : (now?.server ?? null);
            const asked = run.asked?.line.key === line.key ? run.asked : null;
            const marked = session !== null && session.key === selected?.key;
            return (
              <li key={line.key} tabIndex={-1} data-testid="monitor-port" data-port-line={line.key} data-port={line.ports[0]} data-marked={marked || undefined}
                className="relative overflow-hidden rounded-card text-[color:var(--color-text-secondary)] outline-hidden focus-visible:after:pointer-events-none focus-visible:after:absolute focus-visible:after:inset-0 focus-visible:after:rounded-card focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-[color:var(--color-indigo-focus-ring)]"
                style={{ background: marked ? MARKED_GROUND : EMPTY_GROUND }}>
                <ServerBar line={line} said={stopping ? { words: t('act.devServer.stopping'), hidesPorts: false } : outcome && saidOf(outcome)} size={size} dim={dim} nowMs={nowMs} action={
                  asked ? <span aria-hidden className={cn(buttonVariants({ size: 'sm', variant: 'ghost' }), SMALL_BUTTON_CLASS, 'invisible')}>{stopLabel}</span>
                  : session && (server || stopping) ? (
                    <Button size="sm" variant="ghost" data-testid="monitor-stop-server" aria-label={`${stopLabel} :${portsText(line)}`} disabled={run.stopping !== null || !offersStand} className={SMALL_BUTTON_CLASS}
                      onClick={() => {
                        if (server && now) askToStop(root, { line: now, server, sessionNumber: session.number, step: runningCommandOf(session), refused: null });
                      }}>
                      {stopLabel}
                    </Button>
                  ) : null} />
                {asked ? <StopQuestion question={asked} narrow={size === 's'} takesFocus={takesFocus} /> : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {apps.length > 0 ? <AppCells apps={apps} size={size} dim={dim} underServers={servers.length > 0} nowMs={nowMs} /> : null}
      <LiveAnnouncer message={said ? standing.get(said.question.line.key)!.words : ''} />
    </section>
  );
}
