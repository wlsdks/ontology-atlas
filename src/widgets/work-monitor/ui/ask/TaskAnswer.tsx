import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { useTimeout } from '@/shared/lib/scheduling/use-timeout';
import type { TaskAsk } from '@/shared/contract/task-asks';
import { Button } from '@/shared/ui';
import type { OpenTerminal } from '@/features/terminal';
import { NO_DRAFT } from '@/shared/lib/agent-chat/choice-draft';

import { isAnsweredUnseen, isFoldedNow, wordsOf, type Outcome, type Said, type Unsent } from '../../model/ask/task-asks';
import { StateGlyph } from '@/shared/ui/marks/state-glyph';
import { AnswerCard } from './AnswerCard';
import { firstLineOf, useTitleOf } from './asked-words';
import { pageAsks } from '../../model/ask/page-asks';
import { TALK_CARD_CLASS } from './ask-classes';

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
  const waiting = state.asks.filter((ask) => ask.task === task);
  const asks = waiting.filter((ask) => !isAnsweredUnseen(ask, goesOn, readAtMs));
  // One that was answered where Atlas does not see it ends as one that left, but its words are still in its draft.
  const unseen = asks.length === 0 ? (waiting.at(-1) ?? null) : null;
  const unseenWords = unseen ? wordsOf(state.drafts[unseen.id] ?? NO_DRAFT) : '';
  const outcome: Outcome | null = state.outcomes[task] ?? (unseen && { ask: unseen, is: 'elsewhere' });
  const unsent: Unsent | null = state.unsent[task] ?? (unseen && unseenWords ? { ask: unseen, words: unseenWords } : null);

  /** A request that left for the terminal is said on the page only to somebody who was at it. */
  const [wasAtIt, setWasAtIt] = useState(false);
  const [seenOutcome, setSeenOutcome] = useState<string | null>(null);
  const outcomeKey = outcome && `${outcome.ask.id} ${outcome.is}`;
  if (outcomeKey !== seenOutcome) {
    setSeenOutcome(outcomeKey);
    // eslint-disable-next-line react-hooks/refs -- read once for each outcome, as it first shows
    setWasAtIt(insideRef.current);
  }
  let shows: 'card' | 'folded' | 'said' | 'late' | null = null;
  if (asks.length > 0) shows = isFoldedNow(state, task, asks, isFileOpen) ? 'folded' : 'card';
  else if (outcome !== null && outcome.is !== 'elsewhere') shows = 'said';
  else if (unsent !== null || (outcome !== null && wasAtIt)) shows = 'late';
  return { task, state, asks, outcome, unsent, shows, insideRef };
}
export type TaskAnswerView = ReturnType<typeof useTaskAnswer>;

export interface TaskAnswerProps {
  view: TaskAnswerView;
  /** The terminal it stands over; `null` in the conversation. */
  terminal: OpenTerminal | null;
  /** Gives the keyboard to what it stands over. */
  focusBelow: () => void;
  titleRef: RefObject<HTMLHeadingElement | null>;
  onShift?: (px: number, end: number) => void;
  /** A changed file stands in place of the terminal: right under a row that waits, and over its foot for one that leaves by itself, so the text never moves. */
  isOverFile?: boolean;
  /** Gives the keyboard to the open file the card stood over; `false` where there is none. */
  focusFile?: () => boolean;
  /** On the board of worktrees, where it is what the person came for: never folded. */
  isLarge?: boolean;
  /** On a screen other than Work, whose keys do not lead to it. */
  isOutsideWork?: boolean;
}

/** What the agent asks and the answers to it, over the top of its terminal or at the foot of its conversation; it says as well how the last one ended. */
export function TaskAnswer({ view, terminal, focusBelow, titleRef, onShift = NO_SHIFT, isOverFile = false, focusFile = NO_FILE, isLarge = false, isOutsideWork = false }: TaskAnswerProps) {
  const t = useTranslations('workStatus.answerHere');
  const titleOf = useTitleOf();
  const { task, state, asks, outcome, unsent, insideRef } = view;
  const isInTalk = terminal === null;
  const stands = isInTalk ? shownInTalk(view) : view.shows;
  const shows = isLarge && stands === 'folded' ? 'card' : stands;
  const [wanted, setWanted] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const found = asks.findIndex(({ id }) => id === wanted);
  const at = found < 0 ? 0 : found;
  const ask = asks[at] ?? null;
  const left = unsent?.ask ?? outcome?.ask ?? null;
  useTimeout(() => pageAsks.dismiss(task), view.shows === 'said' ? { after: SAID_MS } : null);
  useEffect(() => {
    if (shows !== 'card') onShift(0, 0);
  }, [shows, onShift]);

  // The keyboard goes on to what stands now: the next request, or the words that were not sent. To the terminal, where
  // the next key could answer, or the file it stood over, it goes only after the person's own answer.
  const standing = `${shows} ${shows === 'late' ? left?.id : ask?.id}`;
  const stood = useRef(standing);
  useLayoutEffect(() => {
    if (stood.current === standing) return;
    stood.current = standing;
    if (!insideRef.current) return;
    if (titleRef.current) return titleRef.current.focus({ preventScroll: true });
    insideRef.current = false;
    if (view.shows === 'said' && !focusFile()) focusBelow();
  }, [standing, view.shows, focusBelow, titleRef, insideRef, focusFile]);
  useEffect(() => {
    if (isOutsideWork || state.goesTo !== task || titleRef.current === null) return;
    titleRef.current.focus({ preventScroll: true });
    pageAsks.hasArrived();
  }, [isOutsideWork, state.goesTo, task, standing, titleRef]);
  useEffect(() => {
    const onFocusMoved = ({ target }: FocusEvent) => {
      if (target instanceof Node && !boxRef.current?.contains(target)) insideRef.current = false;
    };
    document.addEventListener('focusin', onFocusMoved);
    return () => document.removeEventListener('focusin', onFocusMoved);
  }, [insideRef]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || isImeComposing(event)) return;
    event.preventDefault();
    event.stopPropagation();
    insideRef.current = false;
    focusBelow();
  };

  const close = () => {
    pageAsks.close(task, left!.id);
    if (asks.length > 0) return;
    insideRef.current = false;
    if (!focusFile()) focusBelow();
  };
  const closeButton = <Button size="xs" variant="outline" data-testid="work-ask-close" onClick={close}>{t('close')}</Button>;
  const card = shows === 'late' ? (
    <Line titleRef={titleRef} isInTalk={isInTalk} state="late" words={t('leftForTerminal')} more={firstLineOf(left!)}>
      {unsent ? <CopyWords text={unsent.words} /> : null}
      {closeButton}
    </Line>
  ) : ask && shows === 'folded' ? (
    <Line titleRef={titleRef} isInTalk={isInTalk} state="folded" words={titleOf(ask, true)} more={firstLineOf(ask)}>
      {asks.length > 1 ? <span data-testid="work-ask-page" className="text-body leading-body tabular-nums text-[color:var(--color-text-secondary)]">{t('page', { at: at + 1, count: asks.length })}</span> : null}
      <Button size="xs" variant="primary" data-testid="work-ask-show" onClick={() => pageAsks.show(task)}>{t('show')}</Button>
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
      unsent={unsent ? (
        <div data-testid="work-ask-unsent" className="flex items-center gap-2 text-body leading-body text-[color:var(--color-text-secondary)]">
          <span className="min-w-0 flex-1">{t('lastUnsent')}</span>
          <CopyWords text={unsent.words} />
          {closeButton}
        </div>
      ) : null}
      onTurn={(to) => setWanted(asks[at + to]?.id ?? null)}
      onFold={isLarge ? null : () => pageAsks.fold(task)}
      onShift={onShift}
      onDraft={(change) => pageAsks.draft(ask.id, change)}
      onAnswer={(answer) => void pageAsks.answer(ask.id, answer)}
    />
  ) : outcome !== null && shows === 'said' ? <Line state="said" words={outcome.is === 'elsewhere' ? '' : t(saidOf(outcome.ask, outcome.is))} more={firstLineOf(outcome.ask)} /> : null;

  return (
    <>
      <p role="status" data-testid="work-ask-status" className="sr-only">
        {outcome?.is === 'elsewhere' && !ask ? t('leftForTerminalSaid') : outcome && outcome.is !== 'elsewhere' && !ask ? t(saidOf(outcome.ask, outcome.is)) : ask ? (isOutsideWork ? titleOf(ask) : `${titleOf(ask)}. ${t('goToIt')}`) : ''}
      </p>
      {card === null ? null : (
        <div
          ref={boxRef}
          data-testid="work-ask"
          data-work-ask
          onFocus={() => { insideRef.current = true; }}
          // In the app a pressed button takes no focus, and the terminal loses its own.
          onPointerDown={() => { insideRef.current = true; }}
          onKeyDown={onKeyDown}
          // The strip under it hides a row of the terminal that would show in part.
          className={isInTalk ? 'flex min-h-0 flex-col' : cn('pointer-events-none absolute inset-x-0 z-2 bg-[color:var(--color-canvas)]', isOverFile && shows === 'said' ? 'bottom-0' : 'top-0', (shows === 'card' ? 'pb-2' : !isOverFile && 'pb-2.5'))}
        >
          {card}
        </div>
      )}
    </>
  );
}

/** The conversation tells by itself what was given and what went back to the terminal; words nobody got are still offered. */
export const shownInTalk = ({ shows, unsent }: Pick<TaskAnswerView, 'shows' | 'unsent'>): TaskAnswerView['shows'] =>
  shows === 'said' || (shows === 'late' && unsent === null) ? null : shows;

/** What was given, in the words of its button: a plan is gone along with, not allowed once. */
function saidOf(ask: TaskAsk, is: Said) {
  if (ask.what.kind !== 'plan' || is === 'sent') return is;
  return is === 'allowed' ? 'planAllowed' : 'planKept';
}

/** One row in place of the card. */
function Line({ titleRef, isInTalk = false, state, words, more, children }: { titleRef?: RefObject<HTMLHeadingElement | null>; isInTalk?: boolean; state: 'folded' | 'said' | 'late'; words: string; more: string | null; children?: ReactNode }) {
  return (
    <section data-testid={`work-ask-${state}`} data-state={state} className={cn('motion-swap-in pointer-events-auto flex items-center bg-[color:var(--color-frame)] pl-[var(--card-pad)] pr-2', isInTalk ? cn('min-h-10 gap-2', TALK_CARD_CLASS) : 'h-9 gap-3')}>
      {isInTalk && state === 'folded' ? <StateGlyph glyph="waits" /> : null}
      <h3 ref={titleRef} tabIndex={-1} className="min-w-0 truncate text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] outline-none">{words}</h3>
      <span className="min-w-0 flex-1 truncate font-terminal text-terminal leading-terminal text-[color:var(--color-text-tertiary)]">{more}</span>
      <span className="flex flex-none items-center gap-3">{children}</span>
    </section>
  );
}

function CopyWords({ text }: { text: string }) {
  const t = useTranslations('workStatus.answerHere');
  const { state, copy } = useCopyFeedback();
  return <Button size="xs" variant="outline" data-testid="work-ask-copy" onClick={() => void copy(text)}>{t(state === 'copied' ? 'copied' : 'copyWords')}</Button>;
}
