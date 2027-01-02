import { type ReactNode, type RefObject, useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, MessageSquare, SquareTerminal } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import { useTimeout } from '@/shared/lib/scheduling/use-timeout';
import { WorkProgress } from '@/shared/motion/status-glyphs/WorkProgress';
import { Button } from '@/shared/ui';
import { RowDisclosure } from '@/shared/ui/controls/row-disclosure';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { StateGlyph } from '@/widgets/work-monitor';

import type { CutOffCard as Card } from '../../../../model/work/cut-off/go-on-with-all';
import { mayOpenAgain } from '../../../../model/work/cut-off/offer';
import { useHandHold } from '../../use-hand-hold';
import { FOCUS_CLASS, RAISED_CLASS } from '../../work-classes';
import { CutOffReasons, type CutOffReasonsProps } from './CutOffReasons';
import { TellEach } from './TellEach';

/** How long a good end is told before the card leaves. */
const TOLD_MS = 4000;

/** Opening takes the place of the offer: the second half of a double press on it must not stop what the first began. */
const NO_STOP_MS = 500;

const LINE_CLASS = 'grid min-h-5 grid-cols-[0.875rem_minmax(0,1fr)] items-start gap-x-2.5 text-body leading-body text-[color:var(--color-text-secondary)] [&>svg]:mt-0.75';
const TITLE_CLASS = 'text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]';
const ICON_CLASS = 'text-[color:var(--color-text-tertiary)]';
const QUIET_BUTTON_CLASS = 'flex-none px-3 text-[color:var(--color-text-secondary)]';

const Line = ({ icon, children }: { icon: ReactNode; children: ReactNode }) => <li className={LINE_CLASS}>{icon}<span className="min-w-0 break-words">{children}</span></li>;

const Chevron = ({ isOpen }: { isOpen: boolean }) => <ChevronDown size={ICON_SIZE.md} aria-hidden className={cn(ICON_CLASS, 'transition-transform duration-[var(--motion-fast)] motion-reduce:transition-none', !isOpen && '-rotate-90')} />;

/** That the one at work is told to go on; opens in place to the very words, which go out in the person's name. */
function ToldLine({ children }: { children: string }) {
  const says = useTranslations('workStatus.startWork.cutOff')('says');
  const [isOpen, setIsOpen] = useState(false);
  const id = useId();
  return (
    <li>
      <button type="button" data-testid="work-cut-off-told" aria-expanded={isOpen} aria-controls={id} onClick={() => setIsOpen(!isOpen)} className={cn('-mx-2 grid w-[calc(100%+1rem)] grid-cols-[0.875rem_minmax(0,1fr)_0.875rem] items-center gap-x-2.5 rounded-card px-2 py-0.5 text-left text-body leading-body text-[color:var(--color-text-secondary)] transition-colors hover:bg-[color:var(--color-overlay-2)]', FOCUS_CLASS)}>
        <MessageSquare size={ICON_SIZE.md} aria-hidden className={ICON_CLASS} />
        <span className="break-words">{children}</span>
        <Chevron isOpen={isOpen} />
      </button>
      <div className="-mx-2"><RowDisclosure open={isOpen} id={id}><p className="rounded-card bg-[color:var(--color-canvas)] px-2 py-2 text-body leading-body text-[color:var(--color-text-secondary)]">{says}</p></RowDisclosure></div>
    </li>
  );
}

type Parts = Omit<CutOffReasonsProps, 'left' | 'label'>;

/** How many cannot go on; opens in place to why. */
function Fold({ left, ...parts }: Pick<CutOffReasonsProps, 'left'> & Parts) {
  const t = useTranslations('workStatus.startWork.cutOff');
  const [isOpen, setIsOpen] = useState(false);
  const id = useId();
  const label = t('cannot', { count: left.length });
  return (
    <div className="px-1 pb-1">
      <button type="button" data-testid="work-cut-off-fold" aria-expanded={isOpen} aria-controls={id} onClick={() => setIsOpen(!isOpen)} className={cn('grid h-8 w-full grid-cols-[0.875rem_minmax(0,1fr)] items-center gap-x-2.5 rounded-card px-2 text-left text-body leading-body text-[color:var(--color-text-secondary)] transition-colors hover:bg-[color:var(--color-overlay-2)]', FOCUS_CLASS)}>
        <Chevron isOpen={isOpen} />
        <span className="truncate">{label}</span>
      </button>
      <RowDisclosure open={isOpen} id={id}><CutOffReasons left={left} label={label} {...parts} /></RowDisclosure>
    </div>
  );
}

/** What is asked: how many were at work and how many at rest. All are only opened, but one alone at work is told to go on. */
function Offer({ id, card: { atWork, atRest, left }, onGoOn, onLetBe }: { id: string; card: Extract<Card, { is: 'offers' }>; onGoOn: () => void; onLetBe: () => void }) {
  const t = useTranslations('workStatus.startWork.cutOff');
  const word = useTranslations('workStatus.startWork')('continue');
  const count = atWork.length + atRest.length;
  const all = count + left.length;
  const isOne = all === 1;
  const told = atWork.length === 0 ? null : isOne ? <ToldLine>{t('oneAtWork')}</ToldLine> : <Line icon={<MessageSquare size={ICON_SIZE.md} aria-hidden className={ICON_CLASS} />}>{t('atWork', { count: atWork.length })}</Line>;
  const opened = atRest.length > 0 ? <Line icon={<SquareTerminal size={ICON_SIZE.md} aria-hidden className={ICON_CLASS} />}>{isOne ? t('oneAtRest') : t('atRest', { count: atRest.length })}</Line> : null;
  return (
    <>
      <div className="grid gap-1.5">
        <h2 id={id} className={TITLE_CLASS}>{t('title', { count: all })}</h2>
        <ul className="grid gap-1">{told}{opened}</ul>
      </div>
      <div className="flex gap-1">
        <Button key="go" size="sm" data-testid="work-cut-off-go" data-leads className="min-w-0 flex-1 px-2" onClick={onGoOn}>{isOne ? word : t(left.length === 0 ? 'goAll' : 'goSome', { count })}</Button>
        <Button size="sm" variant="ghost" data-testid="work-cut-off-leave" className={QUIET_BUTTON_CLASS} onClick={onLetBe}>{t('leave', { count })}</Button>
      </div>
    </>
  );
}

function Opening({ id, card: { now, done, total, isStopping }, nameOf, onStop }: { id: string; card: Extract<Card, { is: 'opens' }>; nameOf: Parts['nameOf']; onStop: () => void }) {
  const t = useTranslations('workStatus.startWork.cutOff');
  const [canStop, setCanStop] = useState(false);
  useTimeout(() => setCanStop(true), { after: NO_STOP_MS });
  return (
    <>
      <div className="grid gap-1.5">
        <div className="flex items-baseline gap-2">
          <h2 id={id} className={cn(TITLE_CLASS, 'min-w-0 flex-1')}>{t('opens')}</h2>
          <span className="text-body leading-body tabular-nums text-[color:var(--color-text-secondary)]">{t('of', { done, total })}</span>
        </div>
        <div className="grid gap-1">
          <div className="flex h-5 items-center"><WorkProgress phase="running" done={done} total={total} label={t('opens')} /></div>
          <p className={LINE_CLASS}><StateGlyph glyph="works" /><span title={nameOf(now)} className="truncate">{nameOf(now)}</span></p>
        </div>
      </div>
      <Button key="stop" size="sm" variant="outline" data-testid="work-cut-off-stop" data-leads aria-disabled={isStopping || undefined} className="w-full" onKeyDown={(event) => event.repeat && event.preventDefault()} onClick={() => canStop && onStop()}>{t(isStopping ? 'stopping' : 'stop')}</Button>
    </>
  );
}

function NotAllOpened({ id, card: { count, left }, onAgain, onClose, ...parts }: { id: string; card: Extract<Card, { is: 'opened' }>; onAgain: (tasks: string[]) => void; onClose: () => void } & Parts) {
  const t = useTranslations('workStatus.startWork.cutOff');
  const again = left.filter(mayOpenAgain).map(({ task }) => task);
  const title = t('leftTitle', { count: left.length });
  return (
    <>
      <div className="grid gap-0.5">
        <h2 id={id} className={TITLE_CLASS}>{title}</h2>
        {count > 0 ? <p className="text-body leading-body text-[color:var(--color-text-secondary)]">{t('opened', { count })}</p> : null}
      </div>
      <div className="-mx-2"><CutOffReasons left={left} label={title} {...parts} /></div>
      <div className="flex gap-1">
        {again.length > 0 ? <Button key="again" size="sm" variant="outline" data-testid="work-cut-off-again" data-leads className="min-w-0 flex-1 px-2" onClick={() => onAgain(again)}>{t('again', { count: again.length })}</Button> : null}
        <Button size="sm" variant={again.length > 0 ? 'ghost' : 'outline'} data-testid="work-cut-off-close" data-leads={again.length === 0 || undefined} className={again.length > 0 ? QUIET_BUTTON_CLASS : 'flex-1'} onClick={onClose}>{again.length > 0 ? t('leave', { count: left.length }) : t('close')}</Button>
      </div>
    </>
  );
}

export interface CutOffCardProps extends Parts {
  card: Card | null;
  /** Why the press that lets them be was not taken. */
  notLetBe: unknown;
  /** The whole list, whose hand holds the card in its place. */
  list: RefObject<HTMLElement | null>;
  onGoOn: () => void;
  onAgain: (tasks: string[]) => void;
  onStop: () => void;
  onLetBe: () => void;
  onTell: (task: string) => void;
  onTellNone: () => void;
  onRead: () => void;
}

/** What Atlas cut off as it closed, over the list: one press opens all of it, those at work are then told to go on one by one, and what did not open says why. */
export function CutOffCard({ card, notLetBe, list, onGoOn, onAgain, onStop, onLetBe, onTell, onTellNone, onRead, taskOf, nameOf, onOpen }: CutOffCardProps) {
  const t = useTranslations('workStatus.startWork.cutOff');
  const other = useTranslations('workStatus.startWork')('fail.other');
  const sentenceOf = useFailureSentence();
  const id = useId();
  const box = useRef<HTMLElement>(null);
  const isHeld = useHandHold(list);
  const isWhole = card?.is === 'opened' && card.left.length === 0;
  const [isTold, setIsTold] = useState(false);
  if (isTold && !isWhole) setIsTold(false);
  useTimeout(() => setIsTold(true), isWhole ? { after: TOLD_MS } : null);
  useEffect(() => {
    // The rows under a hand keep their place.
    if (isTold && !isHeld) onRead();
  }, [isTold, isHeld, onRead]);

  const hasFocus = useRef(false);
  const stands = card === null ? null : isWhole ? 'whole' : card.is;
  const untoldCount = card?.is === 'tells' ? card.untold.length : 0;
  useEffect(() => {
    if (!hasFocus.current) return;
    const next = box.current?.querySelector<HTMLElement>('[data-leads]') ?? list.current?.querySelector<HTMLElement>('[data-new-worktree]');
    next?.focus({ preventScroll: true });
    hasFocus.current = box.current?.contains(document.activeElement) ?? false;
  }, [stands, untoldCount, list]);

  const parts = { taskOf, nameOf, onOpen };
  const said = stands === 'opens' ? t('opens') : card?.is === 'tells' ? t('untold', { count: card.untold.length }) : card?.is === 'opened' ? (isWhole ? t('all', { count: card.count }) : t('leftTitle', { count: card.left.length })) : '';
  const status = <p role="status" className="sr-only">{said}</p>;
  if (card === null) return status;
  const hasFold = card.is !== 'opened' && card.left.length > 0;
  return (
    <>
      {status}
      <section
        ref={box}
        aria-labelledby={id}
        data-testid="work-cut-off"
        data-is={stands}
        onFocus={() => void (hasFocus.current = true)}
        // A pressed button that leaves the page sends no blur, so the focus is still the card's.
        onBlur={(event) => void (hasFocus.current = event.currentTarget.contains(event.relatedTarget))}
        className={cn('motion-swap-in mx-2 mb-2 flex-none rounded-panel motion-reduce:[animation:none]', RAISED_CLASS)}
      >
        <div className={cn('grid gap-3 p-3', hasFold && 'pb-2')}>
          {card.is === 'offers' ? <Offer id={id} card={card} onGoOn={onGoOn} onLetBe={onLetBe} />
            : card.is === 'opens' ? <Opening id={id} card={card} nameOf={nameOf} onStop={onStop} />
            : card.is === 'tells' ? <TellEach id={id} untold={card.untold} nameOf={nameOf} onOpen={onOpen} onTell={onTell} onTellNone={onTellNone} />
            : isWhole ? <p id={id} className={cn(LINE_CLASS, 'text-[color:var(--color-text-primary)]')}><StateGlyph glyph="done" />{t('all', { count: card.count })}</p>
            : <NotAllOpened id={id} card={card} onAgain={onAgain} onClose={onLetBe} {...parts} />}
          {notLetBe === null ? null : <p role="alert" data-testid="work-cut-off-failed" className="text-body leading-body text-[color:var(--color-text-primary)]">{sentenceOf(notLetBe, other).sentence}</p>}
        </div>
        {hasFold ? <Fold left={card.left} {...parts} /> : null}
      </section>
    </>
  );
}
