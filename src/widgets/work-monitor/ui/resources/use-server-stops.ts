import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { useTranslations } from 'use-intl';

import { useFailureLookup } from '@/shared/lib/failures/use-failure-sentence';
import type { ServerStop, ShownServer } from '@/shared/lib/work-status/tauri-work-status';

import { useFrozen } from '../sessions/use-frozen';
import { appPortsOf, portsText, withKeptLines, type AppPorts, type PortLine } from './port-lines';
import { runningCommandOf } from './running-command';
import { askToStop, ENDED, hasEnded, leaveQuestion, standingOutcome, useStopRun, type StopAnswer, type StopQuestion } from './stop-run';
import { memoryText } from './units';

const OUTCOME_WORDS = { 'still-running': 'stillRunning', again: 'again', 'port-held': 'portHeld', 'ended-unchecked': 'endedUnchecked', unknown: 'sentUnchecked' } as const;
const ENDED_ROW = ENDED.map(kind => `[data-status="${kind}"]`).join(', ');

function useOutcomeWords() {
  const t = useTranslations('workStatus.act');
  const failure = useFailureLookup();
  return ({ question }: StopAnswer, outcome: ServerStop): string => {
    const values = { port: portsText('ports' in outcome ? outcome : question.line), number: question.sessionNumber ?? 0 };
    // Without a session no sentence may name one.
    const own = question.sessionNumber === null ? 'devServer.alone' : 'devServer';
    if (outcome.kind === 'not-stopped') return failure(outcome.code === 'target-changed' ? 'server-changed' : outcome.code) ?? t('devServer.notStopped', values);
    if (outcome.kind !== 'stopped' && outcome.kind !== 'port-closed') {
      const said = OUTCOME_WORDS[outcome.kind];
      return said === 'stillRunning' || said === 'again' ? t(`${own}.${said}`, values) : t(`devServer.${said}`, values);
    }
    const memory = memoryText(outcome.memoryBytes);
    if (outcome.kind === 'stopped') return memory ? t('devServer.result', { ...values, memory }) : t('devServer.stopped', values);
    return memory ? t(`${own}.portClosedHolds`, { ...values, memory }) : t(`${own}.portClosed`, values);
  };
}

export interface StopOutcome {
  outcome: ServerStop;
  words: string;
  /** When the stop was answered. */
  atMs: number;
}

/** What stands in the row of a server. */
/** Nothing the person chose has the keyboard: WebKit gives a pressed button none, but what stands around it. */
export const isKeyboardFree = (list: HTMLElement | null): boolean => {
  const active = document.activeElement;
  return active === null || active === document.body || (active !== list && list !== null && active.contains(list));
};

export interface ServerStanding {
  asked: StopQuestion | null;
  isStopping: boolean;
  outcome: StopOutcome | null;
  /** The server a press on Stop asks about; `null`: its row has no Stop. */
  server: ShownServer | null;
  ask: () => void;
}

export interface ServerStops {
  /** `null`: no list in this sample. */
  servers: readonly PortLine[] | null;
  apps: readonly AppPorts[];
  standingOf: (line: Pick<PortLine, 'key'>) => ServerStanding;
  /** No Stop can be pressed now. */
  isHeld: boolean;
  takesFocus: () => boolean;
  /** What the last stop came to, for a screen reader. */
  announced: string;
}

/**
 * The servers and apps that listen, with every question, stop and answer in the row of its server, wherever
 * they are drawn: `list` holds the rows, each marked `data-port-line`, under a heading marked `data-ports-heading`.
 */
export function useServerStops({ root, list, lines, begunAfterMs, offersStand, nowMs }: {
  root: string;
  list: RefObject<HTMLElement | null>;
  /** `null`: no list in this sample. */
  lines: readonly PortLine[] | null;
  /** The sample `lines` are from began no earlier. */
  begunAfterMs: number | null;
  /** The offers in `lines` can still be taken up. */
  offersStand: boolean;
  nowMs: number;
}): ServerStops {
  const run = useStopRun(root);
  const wordsOf = useOutcomeWords();
  const open = run.asked ?? run.stopping;
  // Its offer is gone, so a yes to it could only be answered with "changed".
  const outlived = run.asked !== null && !offersStand;
  useEffect(() => {
    if (outlived) leaveQuestion();
  }, [outlived]);
  // While a question or a stop stands, no row comes or goes under the hand.
  const [held] = useFrozen(lines, open !== null);
  const standing = new Map<string, StopOutcome>();
  const kept = open ? [open.line] : [];
  for (const answer of run.answers) {
    const now = lines?.find(line => line.key === answer.question.line.key) ?? null;
    const outcome = standingOutcome(answer, now, begunAfterMs, nowMs);
    if (!outcome) continue;
    standing.set(answer.question.line.key, { outcome, words: wordsOf(answer, outcome), atMs: answer.atMs });
    kept.push(answer.question.line);
  }
  const present = new Map(lines?.map(line => [line.key, line]));
  const shown = held && withKeptLines(held, kept).map(line => (open?.line.key === line.key ? open.line : line));
  const said = run.answers.findLast(answer => standing.has(answer.question.line.key));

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
    const button = row?.querySelector<HTMLButtonElement>('[data-stop]:not(:disabled)') ?? row?.querySelector<HTMLButtonElement>('button:not(:disabled)');
    const personMovedOn = document.activeElement !== row && !isKeyboardFree(list.current);
    if (!personMovedOn) (button ?? row)?.focus({ preventScroll: true });
    if (personMovedOn || button || offersStand) returnTo.current = null;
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
    if (document.activeElement !== row && !isKeyboardFree(list.current)) return;
    const rows = [...(list.current?.querySelectorAll<HTMLElement>('[data-port-line]') ?? [])];
    const place = row ? rows.indexOf(row) : -1;
    const next = rows.slice(place + 1).concat(rows.slice(0, Math.max(0, place)).reverse()).find(each => !each.querySelector(ENDED_ROW));
    (next ?? list.current?.querySelector<HTMLElement>('[data-ports-heading]'))?.focus({ preventScroll: true });
  });
  const takesFocus = () => isKeyboardFree(list.current) || Boolean(list.current?.contains(document.activeElement));

  return {
    servers: shown?.filter(({ isServer }) => isServer) ?? null,
    apps: shown ? appPortsOf(shown) : [],
    standingOf: line => {
      const outcome = standing.get(line.key) ?? null;
      const now = present.get(line.key);
      const server = outcome !== null && (hasEnded(outcome.outcome) || outcome.outcome.kind === 'port-closed') ? null : (now?.server ?? null);
      return {
        asked: run.asked?.line.key === line.key ? run.asked : null,
        isStopping: run.stopping?.line.key === line.key,
        outcome,
        server,
        ask: () => {
          if (server && now) askToStop(root, { line: now, server, sessionNumber: now.session?.number ?? null, step: now.session && runningCommandOf(now.session), refused: null });
        },
      };
    },
    isHeld: run.stopping !== null || !offersStand,
    takesFocus,
    announced: said ? standing.get(said.question.line.key)!.words : '',
  };
}
