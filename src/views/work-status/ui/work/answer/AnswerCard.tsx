import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { spelledOut } from '@/features/agent-talk';
import type { GivenAnswer, TaskAsk } from '@/shared/contract/task-asks';
import { cn } from '@/shared/lib/cn';
import { scrollEdgeMask } from '@/shared/lib/overlays/use-scroll-edges';
import { IconButton } from '@/shared/ui';
import type { OpenTerminal } from '@/features/terminal';
import { NO_DRAFT, type Draft } from '@/shared/lib/agent-chat/choice-draft';

import { type TaskAsksState } from '../../../model/work/task-asks';
import { effectOf, mayLose } from '../../../model/work/written-file';
import { useAnswerGuard } from '@/widgets/work-monitor';
import { StateGlyph } from '../StateGlyph';
import { FOCUS_CLASS } from '../work-classes';
import { AboutAsked, AskedThing, WhatGoes } from './AskedThing';
import { useTitleOf } from './asked-words';
import { Decide } from './Decide';
import { Questions } from './Questions';
import { CODE_SPACE, linesBelow, useAnswerCover, useBelow } from './use-answer-cover';
import { useAskedFile } from './use-asked-file';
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
  /** `null` on the board of worktrees, where the card stays. */
  onFold: (() => void) | null;
  /** How far the terminal moves down, and where on its place the card ends. */
  onShift: (px: number, end: number) => void;
  onDraft: (change: Partial<Draft>) => void;
  onAnswer: (answer: GivenAnswer) => void;
}

/** One request with its answers, over the top of the terminal that shows the same question or at the foot of the conversation. */
export function AnswerCard({ ask, draft = NO_DRAFT, press, at, count, terminal, titleRef, unsent, onTurn, onFold, onShift, onDraft, onAnswer }: AnswerCardProps) {
  const t = useTranslations('workStatus.answerHere');
  const { id, what } = ask;
  const { file, lookAgain } = useAskedFile(ask);
  const read = file?.is === 'read' ? file.file : null;
  const effect = useMemo(() => (what.kind === 'write' && read ? effectOf(what.text, read) : null), [what, read]);
  const plainTitle = useTitleOf()(ask);
  const title = effect && what.kind === 'write' && effect.how !== 'writes' ? t(effect.how === 'creates' ? 'createsFile' : 'overwritesFile', { file: spelledOut(what.file) }) : plainTitle;
  const isReading = file?.is === 'reads' && file.isSaid;
  const [head, body, foot, text] = [useRef<HTMLElement>(null), useRef<HTMLDivElement>(null), useRef<HTMLElement>(null), useRef<HTMLDivElement>(null)];
  const isCode = CODE_KINDS.has(ask.what.kind);
  /** Rows with a ground of their own reach from the head to the foot. */
  const isBanded = (what.kind === 'edit' || (what.kind === 'write' && Boolean(effect?.rows?.length))) && what.others.length === 0;
  const space = isBanded ? 0 : CODE_SPACE;
  const drawn = `${id} ${file?.is === 'read' ? file.turn : file?.is}`;
  const cover = useAnswerCover(terminal, { text, head, body, foot }, isCode, space);
  const below = useBelow(text, drawn, space);
  const isCut = cover?.isCut ?? false;
  const goesOn = isCut && below.px > SEEN_TO_THE_END_PX;
  const guard = useAnswerGuard(`${drawn} ${cover?.height}`);
  const [checks, setChecks] = useState(false);
  /** Rises with each answer and typed word, so an Allow whose look is still under way is known to be overtaken. */
  const presses = useRef(0);
  const overtake = () => {
    presses.current += 1;
    setChecks(false);
  };
  /** Why the last Allow did not go out; `before` is how many lines the person had seen go. */
  const [held, setHeld] = useState<{ why: 'changed' | 'unread'; before: number } | null>(null);
  /** An Allow counts for what the person saw: a file that was changed since is shown first, and one that cannot be looked at again takes a second press. */
  const answer = async (given: GivenAnswer) => {
    if (given.kind === 'allow-once' && checks) return undefined;
    overtake();
    if (given.kind !== 'allow-once' || what.kind !== 'write') return onAnswer(given);
    const mine = presses.current;
    setChecks(true);
    const looked = await lookAgain();
    if (mine !== presses.current) return undefined;
    setChecks(false);
    if (looked === 'same' || (looked === 'unread' && held?.why === 'unread')) {
      setHeld(null);
      return onAnswer(given);
    }
    return setHeld({ why: looked, before: effect?.gone ?? 0 });
  };
  const now = effect?.gone ?? 0;
  const notice = held === null ? null : (
    <p role="alert" data-testid="work-ask-held" className="text-body leading-body tabular-nums break-keep text-[color:var(--color-status-warning)]">
      {held.why === 'unread' ? t('notCheckedAgain') : now === held.before ? t('changedMeanwhile') : t('changedCount', { before: held.before, now })}
    </p>
  );
  // The conversation holds the card at its foot, so there a notice in the head moves no button.
  const isInHead = terminal === null && held?.why === 'changed';
  const [saysWordsWait, setSaysWordsWait] = useState(false);
  const sending = press === undefined || press === 'failed' || press === 'unknown' ? null : press;
  const [shift, end] = [cover?.shift ?? 0, cover?.height ?? 0];
  useEffect(() => onShift(shift, end), [onShift, shift, end]);
  return (
    <section aria-labelledby="work-ask-title" data-is={ask.what.kind} style={cover?.height == null ? undefined : { height: cover.height }} className={cn('motion-swap-in pointer-events-auto flex min-h-0 flex-col bg-[color:var(--color-frame)]', terminal ? 'overflow-hidden rounded-panel [--card-pad:1.5rem]' : TALK_CARD_CLASS)}>
      <header ref={head} className={"flex flex-none items-start gap-2.5 pb-3 pl-[var(--card-pad)] pr-2 pt-3.5"}>
        <span className="grid h-6 flex-none place-items-center"><StateGlyph glyph="waits" /></span>
        <div className="min-w-0 flex-1">
        <h3 ref={titleRef} id="work-ask-title" tabIndex={-1} data-testid="work-ask-title" className="wrap-anywhere text-title leading-title font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] outline-none">{title}</h3>
          {effect ? <WhatGoes effect={effect} /> : isReading ? <p data-testid="work-ask-reads" className="pt-0.5 text-body leading-body text-[color:var(--color-text-secondary)]">{t('readingNow')}</p> : null}
          {isInHead ? notice : null}
        </div>
        {count > 1 ? (
          <span data-testid="work-ask-page" className="-mt-0.5 flex flex-none items-center gap-0.5 text-body leading-body tabular-nums text-[color:var(--color-text-secondary)]">
            <span className="pr-1">{t('page', { at: at + 1, count })}</span>
            <IconButton size="sm" label={t('previous')} hoverInk="strong" disabled={at === 0} data-testid="work-ask-previous" onClick={() => onTurn(-1)}><ChevronLeft size={14} aria-hidden /></IconButton>
            <IconButton size="sm" label={t('next')} hoverInk="strong" disabled={at === count - 1} data-testid="work-ask-next" onClick={() => onTurn(1)}><ChevronRight size={14} aria-hidden /></IconButton>
          </span>
        ) : null}
        {onFold ? <IconButton size="sm" className="-mt-0.5" label={t('fold')} hoverInk="strong" data-testid="work-ask-fold" onClick={onFold}><ChevronUp size={14} aria-hidden /></IconButton> : null}
      </header>
      <div
        ref={text}
        role={isCut ? 'region' : undefined}
        tabIndex={isCut ? 0 : undefined}
        aria-label={isCut ? title : undefined}
        data-testid="work-ask-text"
        style={cover ? { ...(cover.text === null ? null : { height: cover.text }), ...(goesOn && (!isCode || terminal === null) ? scrollEdgeMask('bottom') : null) } : undefined}
        className={cn(terminal ? 'flex-none' : 'min-h-0', 'overflow-x-hidden overflow-y-auto overscroll-contain px-[var(--card-pad)] [scrollbar-width:none]', isCode && 'bg-[color:var(--color-elevated)]', FOCUS_CLASS)}
      >
        <div ref={body} className={isBanded ? undefined : isCode ? 'py-2' : 'pb-1'}>
          {ask.what.kind === 'choice' ? <Questions questions={ask.what.questions} draft={draft} isSending={sending !== null} onChange={onDraft} /> : <AskedThing what={ask.what} written={effect?.rows ?? null} />}
        </div>
      </div>
      {/* What is left of the terminal's last row stands evenly around the answers. */}
      <div className="flex flex-1 flex-col justify-center">
      <footer ref={foot} className={cn('grid flex-none gap-2.5 px-[var(--card-pad)] pb-4 pt-3', isCut && !isCode && 'border-t border-[color:var(--color-divider)]')}>
        {unsent}
        {isCut ? <p data-testid="work-ask-below" className={cn('text-body leading-body tabular-nums', goesOn ? 'text-[color:var(--color-text-secondary)]' : 'invisible')}>{!isCode ? t('goesOn') : below.gone + below.come > 0 ? t('linesBelow', { gone: below.gone, come: below.come, of: below.gone === 0 ? 'come' : below.come === 0 ? 'gone' : 'both' }) : t('moreLines', { count: linesBelow(below.px) })}</p> : null}
        <AboutAsked ask={ask} />
        <Decide ask={ask} isReading={isReading} isChecking={checks} isGrave={effect !== null && mayLose(effect)} draft={draft} sending={sending} notice={isInHead ? null : notice} guard={guard} trouble={press === 'failed' || press === 'unknown' ? press : null} saysWordsWait={saysWordsWait} onWordsWait={() => setSaysWordsWait(true)} onDraft={(change) => { setSaysWordsWait(false); overtake(); onDraft(change); }} onAnswer={(given) => void answer(given)} />
      </footer>
      </div>
    </section>
  );
}
