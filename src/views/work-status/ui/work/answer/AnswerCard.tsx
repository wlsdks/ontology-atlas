import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { GivenAnswer, TaskAsk } from '@/shared/contract/task-asks';
import { cn } from '@/shared/lib/cn';
import { scrollEdgeMask } from '@/shared/lib/overlays/use-scroll-edges';
import { IconButton } from '@/shared/ui';
import type { OpenTerminal } from '@/features/terminal';
import { NO_DRAFT, type Draft } from '@/shared/lib/agent-chat/choice-draft';

import { type TaskAsksState } from '../../../model/work/task-asks';
import { useAnswerGuard } from '@/widgets/work-monitor';
import { COMMAND_CLASS } from '../elsewhere/DoingNow';
import { StateGlyph } from '../StateGlyph';
import { FOCUS_CLASS } from '../work-classes';
import { AboutAsked, AskedThing } from './AskedThing';
import { useTitleOf } from './asked-words';
import { Decide } from './Decide';
import { Questions } from './Questions';
import { linesBelow, useAnswerCover, useBelow } from './use-answer-cover';
import { TALK_CARD_CLASS } from '../talk/talk-classes';

const CODE_KINDS: ReadonlySet<TaskAsk['what']['kind']> = new Set(['command', 'write', 'edit']);
/** Less than this below is the rounding of a row. */
const SEEN_TO_THE_END_PX = 2;

export interface AnswerCardProps {
  ask: TaskAsk;
  draft?: Draft;
  press: TaskAsksState['presses'][string] | undefined;
  /** Which of how many requests of the task it is. */
  at: number;
  count: number;
  /** The terminal it stands over; `null` in the conversation, where it is as tall as it needs and folds down. */
  terminal: OpenTerminal | null;
  titleRef: RefObject<HTMLHeadingElement | null>;
  /** What was written for the request before this one and never sent. */
  unsent: ReactNode;
  onTurn: (to: 1 | -1) => void;
  /** `null` on the board of worktrees, where the card is large and stays. */
  onFold: (() => void) | null;
  onShift: (px: number) => void;
  onDraft: (change: Partial<Draft>) => void;
  onAnswer: (answer: GivenAnswer) => void;
}

/** One request with its answers, over the top of the terminal that shows the same question or at the foot of the conversation. */
export function AnswerCard({ ask, draft = NO_DRAFT, press, at, count, terminal, titleRef, unsent, onTurn, onFold, onShift, onDraft, onAnswer }: AnswerCardProps) {
  const t = useTranslations('workStatus.answerHere');
  const title = useTitleOf()(ask);
  const [head, body, foot, text] = [useRef<HTMLElement>(null), useRef<HTMLDivElement>(null), useRef<HTMLElement>(null), useRef<HTMLDivElement>(null)];
  const isCode = CODE_KINDS.has(ask.what.kind);
  const cover = useAnswerCover(terminal, { text, head, body, foot }, isCode);
  const below = useBelow(text, cover);
  const isLarge = onFold === null;
  const isCut = cover?.isCut ?? false;
  const goesOn = isCut && below > SEEN_TO_THE_END_PX;
  const guard = useAnswerGuard(`${ask.id} ${cover?.height}`);
  const [saysWordsWait, setSaysWordsWait] = useState(false);
  const sending = press === undefined || press === 'failed' || press === 'unknown' ? null : press;
  const shift = cover?.shift ?? 0;
  useEffect(() => onShift(shift), [onShift, shift]);
  return (
    <section aria-labelledby="work-ask-title" data-is={ask.what.kind} style={cover?.height == null ? undefined : { height: cover.height }} className={cn('motion-swap-in pointer-events-auto flex min-h-0 flex-col bg-[color:var(--color-frame)]', isLarge ? 'rounded-panel [--card-pad:1rem]' : !terminal && TALK_CARD_CLASS)}>
      <header ref={head} className={cn('flex flex-none items-center pl-[var(--card-pad)] pr-2', isLarge ? 'gap-2.5 pb-3 pt-4' : 'gap-3 pb-1.5 pt-2.5')}>
        {isLarge ? <StateGlyph glyph="waits" /> : null}
        <h3 ref={titleRef} id="work-ask-title" tabIndex={-1} data-testid="work-ask-title" className={cn('min-w-0 wrap-anywhere outline-none', isLarge ? 'text-title leading-title font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]' : 'text-body leading-body text-[color:var(--color-text-secondary)]')}>{title}</h3>
        <p data-testid="work-ask-same" className="min-w-0 flex-1 truncate text-body leading-body text-[color:var(--color-text-tertiary)]">{count > 1 || !terminal ? null : t('same')}</p>
        {count > 1 ? (
          <span data-testid="work-ask-page" className="flex flex-none items-center gap-0.5 text-body leading-body tabular-nums text-[color:var(--color-text-secondary)]">
            <span className="pr-1">{t('page', { at: at + 1, count })}</span>
            <IconButton size="sm" label={t('previous')} hoverInk="strong" disabled={at === 0} data-testid="work-ask-previous" onClick={() => onTurn(-1)}><ChevronLeft size={14} aria-hidden /></IconButton>
            <IconButton size="sm" label={t('next')} hoverInk="strong" disabled={at === count - 1} data-testid="work-ask-next" onClick={() => onTurn(1)}><ChevronRight size={14} aria-hidden /></IconButton>
          </span>
        ) : null}
        {onFold ? <IconButton size="sm" label={t('fold')} hoverInk="strong" data-testid="work-ask-fold" onClick={onFold}>{terminal ? <ChevronUp size={14} aria-hidden /> : <ChevronDown size={14} aria-hidden />}</IconButton> : null}
      </header>
      <div
        ref={text}
        role={isCut ? 'region' : undefined}
        tabIndex={isCut ? 0 : undefined}
        aria-label={isCut ? title : undefined}
        data-testid="work-ask-text"
        style={cover ? { ...(cover.text === null ? null : { height: cover.text }), ...(goesOn && !isCode ? scrollEdgeMask('bottom') : null) } : undefined}
        className={cn(terminal ? 'flex-none' : 'min-h-0', 'overflow-x-hidden overflow-y-auto overscroll-contain px-[var(--card-pad)] [scrollbar-width:none]', FOCUS_CLASS)}
      >
        <div ref={body} className={isLarge && ask.what.kind === 'command' ? cn(COMMAND_CLASS, 'mb-3') : 'pb-3'}>
          {ask.what.kind === 'choice' ? <Questions questions={ask.what.questions} draft={draft} isSending={sending !== null} onChange={onDraft} /> : <AskedThing what={ask.what} />}
        </div>
      </div>
      <footer ref={foot} className={cn('grid flex-none gap-2.5 px-[var(--card-pad)] pb-3', isLarge && 'pb-4', isCut && 'border-t border-[color:var(--color-divider)] pt-2')}>
        {unsent}
        {isCut ? <p data-testid="work-ask-below" className={cn('text-body leading-body tabular-nums', goesOn ? 'text-[color:var(--color-status-warning)]' : 'invisible')}>{isCode ? t('moreLines', { count: linesBelow(below) }) : t('goesOn')}</p> : null}
        <AboutAsked ask={ask} />
        <Decide ask={ask} isLarge={isLarge} draft={draft} sending={sending} guard={guard} trouble={press === 'failed' || press === 'unknown' ? press : null} saysWordsWait={saysWordsWait} onWordsWait={() => setSaysWordsWait(true)} onDraft={(change) => { setSaysWordsWait(false); onDraft(change); }} onAnswer={onAnswer} />
      </footer>
    </section>
  );
}
