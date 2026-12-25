import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { useTimeout } from '@/shared/lib/scheduling/use-timeout';
import { Button } from '@/shared/ui';
import type { OpenTerminal } from '@/widgets/terminal';

import { isAnsweredUnseen, type Outcome } from '../../../model/work/task-asks';
import { AnswerCard } from './AnswerCard';
import { firstLineOf, useTitleOf } from './asked-words';
import { pageAsks } from './page-asks';

/** How long the page says what was given. */
const SAID_MS = 2_000;
const NO_SHIFT = () => {};
const NO_FILE = () => false;

export interface TaskAnswerParts {
  task: string;
  terminal: OpenTerminal;
  /** As Claude Code's own list has it: the session does not wait for anybody. */
  goesOn: boolean;
  /** When that list was read. */
  readAtMs: number;
  /** A changed file is open over the terminal, which the card then folds itself for. */
  isFileOpen: boolean;
}

/** The requests of one task's agent that stand on the page, how the last one ended, and what stands of it all. */
export function useTaskAnswer({ task, goesOn, readAtMs, isFileOpen }: Omit<TaskAnswerParts, 'terminal'>) {
  const state = useSyncExternalStore(pageAsks.subscribe, pageAsks.read, pageAsks.read);
  /** Whether the person was in the card as it last stood, whatever has become of it since. */
  const insideRef = useRef(false);
  const asks = state.asks.filter((ask) => ask.task === task && !isAnsweredUnseen(ask, goesOn, readAtMs));
  const isFolded = state.folded[task] ?? isFileOpen;
  const outcome = state.outcomes[task] ?? null;
  const hasUnsent = outcome?.is === 'elsewhere' && outcome.words !== '';

  /** A request that left for the terminal is said on the page only to somebody who was at it. */
  const [wasAtIt, setWasAtIt] = useState(false);
  const [seenOutcome, setSeenOutcome] = useState<Outcome | null>(null);
  if (outcome !== seenOutcome) {
    setSeenOutcome(outcome);
    // eslint-disable-next-line react-hooks/refs -- read once for each outcome, as it first shows
    setWasAtIt(insideRef.current);
  }
  let shows: 'card' | 'folded' | 'said' | 'late' | null = null;
  if (outcome?.is === 'elsewhere' && (hasUnsent || (wasAtIt && asks.length === 0))) shows = 'late';
  else if (asks.length > 0) shows = isFolded ? 'folded' : 'card';
  else if (outcome !== null && outcome.is !== 'elsewhere') shows = 'said';
  return { task, state, asks, outcome, hasUnsent, shows, insideRef };
}
export type TaskAnswerView = ReturnType<typeof useTaskAnswer>;

export interface TaskAnswerProps {
  view: TaskAnswerView;
  terminal: OpenTerminal;
  titleRef: RefObject<HTMLHeadingElement | null>;
  onShift?: (px: number) => void;
  /** A changed file stands right under the row, in place of the terminal. */
  isOverFile?: boolean;
  /** Gives the keyboard to the open file the card stood over; `false` where there is none. */
  focusFile?: () => boolean;
}

/** What the agent asks and the answers to it, over the top of its terminal; it says as well how the last one ended. */
export function TaskAnswer({ view, terminal, titleRef, onShift = NO_SHIFT, isOverFile = false, focusFile = NO_FILE }: TaskAnswerProps) {
  const t = useTranslations('workStatus.answerHere');
  const titleOf = useTitleOf();
  const { task, state, asks, outcome, hasUnsent, shows, insideRef } = view;
  const [wanted, setWanted] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const found = asks.findIndex(({ id }) => id === wanted);
  const at = found < 0 ? 0 : found;
  const ask = asks[at] ?? null;
  const isPassing = outcome !== null && shows !== 'late';
  useTimeout(() => pageAsks.dismiss(task), isPassing ? { after: SAID_MS } : null);
  useEffect(() => {
    if (shows !== 'card') onShift(0);
  }, [shows, onShift]);

  // The keyboard goes on to what stands now: the next request, the words that were not sent, the file it
  // stood over, or the terminal.
  const standing = `${shows} ${shows === 'late' ? outcome!.ask.id : ask?.id}`;
  const stood = useRef(standing);
  useLayoutEffect(() => {
    if (stood.current === standing) return;
    stood.current = standing;
    if (!insideRef.current) return;
    if (titleRef.current) return titleRef.current.focus({ preventScroll: true });
    insideRef.current = false;
    if (!focusFile()) terminal.focus();
  }, [standing, terminal, titleRef, insideRef, focusFile]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    insideRef.current = false;
    terminal.focus();
  };

  const card = shows === 'late' ? (
    <Line titleRef={titleRef} state="late" words={t('leftForTerminal')} more={hasUnsent ? null : firstLineOf(outcome!.ask)}>
      {outcome?.is === 'elsewhere' && hasUnsent ? <CopyWords text={outcome.words} /> : null}
      <Button size="xs" variant="outline" data-testid="work-ask-close" onClick={() => pageAsks.dismiss(task)}>{t('close')}</Button>
    </Line>
  ) : ask && shows === 'folded' ? (
    <Line titleRef={titleRef} state="folded" words={titleOf(ask)} more={firstLineOf(ask)}>
      <Button size="xs" variant="primary" data-testid="work-ask-show" onClick={() => pageAsks.fold(task, false)}>{t('show')}</Button>
    </Line>
  ) : ask ? (
    <AnswerCard
      key={ask.id}
      ask={ask}
      draft={state.drafts[ask.id]}
      press={state.presses[ask.id]}
      at={at}
      count={asks.length}
      terminal={terminal}
      titleRef={titleRef}
      onTurn={(to) => setWanted(asks[at + to]?.id ?? null)}
      onFold={() => pageAsks.fold(task, true)}
      onShift={onShift}
      onDraft={(change) => pageAsks.draft(ask.id, change)}
      onAnswer={(answer) => void pageAsks.answer(ask.id, answer)}
    />
  ) : outcome !== null && shows === 'said' ? <Line state="said" words={outcome.is === 'elsewhere' ? '' : t(outcome.is)} more={firstLineOf(outcome.ask)} /> : null;

  return (
    <>
      <p role="status" data-testid="work-ask-status" className="sr-only">
        {outcome?.is === 'elsewhere' && !ask ? t('leftForTerminalSaid') : outcome && outcome.is !== 'elsewhere' && !ask ? t(outcome.is) : ask ? `${titleOf(ask)}. ${t('goToIt')}` : ''}
      </p>
      {card === null ? null : (
        <div
          ref={boxRef}
          data-testid="work-ask"
          data-work-ask
          onFocus={() => { insideRef.current = true; }}
          onBlur={({ relatedTarget }) => { if (relatedTarget !== null && !boxRef.current?.contains(relatedTarget)) insideRef.current = false; }}
          onKeyDown={onKeyDown}
          // The strip under it hides a row of the terminal that would show in part.
          className={cn('pointer-events-none absolute inset-x-0 top-0 z-2 bg-[color:var(--color-canvas)]', (shows === 'card' || !isOverFile) && 'pb-2.5')}
        >
          {card}
        </div>
      )}
    </>
  );
}

/** One row in place of the card. */
function Line({ titleRef, state, words, more, children }: { titleRef?: RefObject<HTMLHeadingElement | null>; state: 'folded' | 'said' | 'late'; words: string; more: string | null; children?: ReactNode }) {
  return (
    <section data-testid={`work-ask-${state}`} data-state={state} className="motion-swap-in pointer-events-auto flex h-9 items-center gap-3 bg-[color:var(--color-frame)] pl-4.5 pr-2">
      <h3 ref={titleRef} tabIndex={-1} className="flex-none text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] outline-none">{words}</h3>
      <span className="min-w-0 flex-1 truncate font-terminal text-terminal leading-code text-[color:var(--color-text-tertiary)]">{more}</span>
      {children}
    </section>
  );
}

function CopyWords({ text }: { text: string }) {
  const t = useTranslations('workStatus.answerHere');
  const { state, copy } = useCopyFeedback();
  return <Button size="xs" variant="outline" data-testid="work-ask-copy" onClick={() => void copy(text)}>{t(state === 'copied' ? 'copied' : 'copyWords')}</Button>;
}
