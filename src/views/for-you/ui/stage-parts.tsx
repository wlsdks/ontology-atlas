import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { scrollEdgeMask, useScrollEdges } from '@/shared/lib/overlays/use-scroll-edges';
import { useTimeout } from '@/shared/lib/scheduling/use-timeout';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { AgeFigure } from '@/shared/ui/measure';

import { waitAge } from '../model/for-you-row';
import type { ROW_GLYPH } from './ForYouQueue';

export const TERTIARY = 'text-[color:var(--color-text-tertiary)]';
export const SECONDARY = 'text-[color:var(--color-text-secondary)]';
export const PRIMARY = 'text-[color:var(--color-text-primary)]';
export const MONO = 'font-mono text-label leading-label';

/** Stands in for the age while a sentence is split around it, so the age alone can wear its ink. */
export const AGE_SLOT = '\u0000';

/** A sentence written around `AGE_SLOT`, with the age drawn in its place. */
export function AroundAge({ sentence, children }: { sentence: string; children: ReactNode }) {
  const [before = '', after = ''] = sentence.split(AGE_SLOT);
  return <>{before}{children}{after}</>;
}

/**
 * A pane's one scroll area, which fades the edge that hides more. One whose content is text with no
 * control in it is `focusable`: it holds focus while it overflows, so the keyboard can scroll it.
 */
export function PaneScroll({ focusable = false, className, children }: { focusable?: boolean; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const edges = useScrollEdges(ref);
  return (
    <div
      ref={ref}
      data-pane-scroll={focusable ? 'text' : 'rows'}
      data-edge-overflow={edges ?? undefined}
      tabIndex={focusable && edges ? 0 : undefined}
      style={scrollEdgeMask(edges, '2rem')}
      className={cn(
        'atlas-scroll-quiet min-h-0 overflow-y-auto focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Sets its child on the sheet's centre, the free height split 2 above and 3 below. */
export const STAGE_CENTRE = "flex flex-col items-center before:flex-[2_0_0] before:content-[''] after:flex-[3_0_0] after:content-['']";

/** What a toast needs under a card to stand clear of it: 16px, a two-line toast, 16px. */
const TOAST_ROOM_PX = 94;

/** Whether less than a toast's room is free under the card, so a toast must stand above its foot. */
function useCrowdsToast(ref: { current: HTMLElement | null }): boolean {
  const [crowds, setCrowds] = useState(false);
  useLayoutEffect(() => {
    const card = ref.current;
    if (!card || typeof ResizeObserver === 'undefined') return undefined;
    const check = () => setCrowds(window.innerHeight - card.getBoundingClientRect().bottom < TOAST_ROOM_PX);
    const observer = new ResizeObserver(check);
    observer.observe(card);
    if (card.parentElement) observer.observe(card.parentElement);
    check();
    return () => observer.disconnect();
  }, [ref]);
  return crowds;
}

interface StageFormProps {
  head: ReactNode;
  foot: ReactNode;
  children: ReactNode;
}

/** A short item: one card at its own size on the sheet's centre, scrolling inside once it is taller. */
export function StageCard({ head, foot, children }: StageFormProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const crowdsToast = useCrowdsToast(cardRef);
  return (
    <div className={cn(STAGE_CENTRE, 'min-h-0 flex-1 px-6 py-4 @min-[1101px]/for-you:px-[var(--for-you-pad)] @min-[1101px]/for-you:py-6')}>
      <div ref={cardRef} data-testid="for-you-card" className="flex min-h-0 w-full flex-[0_1_auto] flex-col overflow-hidden rounded-panel bg-[color:var(--color-overlay-2)] @min-[1101px]/for-you:max-w-[47.5rem]">
        <div className="flex-none px-6 pt-4.5 @min-[1101px]/for-you:px-8">{head}</div>
        <PaneScroll focusable className="flex-[0_1_auto] px-6 pt-4.5 pb-6 @min-[1101px]/for-you:px-8">{children}</PaneScroll>
        <div data-testid="for-you-foot" data-toast-wall={crowdsToast ? 'bottom' : undefined} className="flex-none border-t border-[color:var(--color-divider)] px-6 pt-4 pb-5 @min-[1101px]/for-you:px-8">
          {foot}
        </div>
      </div>
    </div>
  );
}

/** A long document: the whole sheet from the top, its foot pinned to the window's. */
export function StageSheet({ head, foot, children }: StageFormProps) {
  return (
    <div data-testid="for-you-sheet" className="flex min-h-0 flex-1 flex-col">
      <div className="flex-none px-[var(--for-you-pad)] pt-4.5">{head}</div>
      <PaneScroll focusable className="flex-1 px-[var(--for-you-pad)] pt-5 pb-8">{children}</PaneScroll>
      <div data-testid="for-you-foot" data-toast-wall="bottom" className="flex-none border-t border-[color:var(--color-divider)] px-[var(--for-you-pad)] pt-4 pb-4.5">
        {foot}
      </div>
    </div>
  );
}

/** Who or what asks, and at the right how long it has waited or where it sits. */
export function StageHead({ glyph, name, detail, children }: { glyph: (typeof ROW_GLYPH)[keyof typeof ROW_GLYPH]; name: ReactNode; detail?: string | null; children?: ReactNode }) {
  return (
    <div data-testid="for-you-who" className={cn('flex h-5 min-w-0 items-center gap-2.5 text-body leading-body', TERTIARY)}>
      <AtlasIcon name={glyph} className="size-5 flex-none" />
      <span className="min-w-0 truncate">
        <b className={cn('font-[var(--font-weight-signature)]', SECONDARY)}>{name}</b>
        {detail ? <> · {detail}</> : null}
      </span>
      {children ? <span className="ml-auto flex min-w-0 items-center gap-4 pl-3 tabular-nums">{children}</span> : null}
    </div>
  );
}

/** The question put to the person, over the exact thing it is about. */
export function StageAsk({ children }: { children: ReactNode }) {
  return (
    <h2 data-testid="for-you-ask" className={cn('text-balance break-keep text-display leading-hero font-[var(--font-weight-emphasis)]', PRIMARY)}>
      {children}
    </h2>
  );
}

/** The exact thing an ask is about: the note, the command, the file. */
export function StageInset({ label, className, children }: { label?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <div data-testid="for-you-artifact" className={cn('mt-3.5 rounded-card bg-[color:var(--color-canvas)] px-4.5 pt-3.5 pb-4', className)}>
      {label ? <p className={cn('mb-2 text-label leading-label [overflow-wrap:anywhere]', TERTIARY)}>{label}</p> : null}
      {children}
    </div>
  );
}

export interface Fact {
  id: string;
  label: string;
  value: ReactNode;
  /** The whole value where the row shows a shorter one. */
  title?: string;
  mono?: boolean;
}

/**
 * Facts about the ask, one per row under a divider; `ruled` draws the divider above the first too.
 * `wide` sets the values on the text edge of a card's answers (`AskStage`).
 */
export function FactRows({ facts, ruled = false, wide = false, className }: { facts: readonly Fact[]; ruled?: boolean; wide?: boolean; className?: string }) {
  if (facts.length === 0) return null;
  return (
    <dl className={cn('text-body leading-body', ruled && 'border-t border-[color:var(--color-divider)]', className)}>
      {facts.map((fact) => (
        <div key={fact.id} data-testid={`for-you-fact-${fact.id}`} className={cn('grid border-b border-[color:var(--color-divider)] py-3 last:border-b-0 last:pb-0', wide ? 'grid-cols-[7rem_minmax(0,1fr)]' : 'grid-cols-[6rem_minmax(0,1fr)]')}>
          <dt className={cn('break-keep pr-3', TERTIARY)}>{fact.label}</dt>
          <dd title={fact.title} className={cn('text-pretty [overflow-wrap:anywhere]', SECONDARY, fact.mono && 'font-mono')}>
            {fact.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** One answer: its button, then what pressing it does. */
export function StageAct({ action, children, testId }: { action: ReactNode; children: ReactNode; testId?: string }) {
  return (
    <div data-testid={testId} className="flex items-center gap-4">
      {action}
      <p className={cn('min-w-0 break-keep text-body leading-body', TERTIARY)}>{children}</p>
    </div>
  );
}

/** The second answer: a filled plane with no edge, so the primary button stays the only one that stands out. */
export const QUIET_BUTTON =
  'border-transparent bg-[color:var(--color-overlay-3)] shadow-none hover:border-transparent hover:bg-[color:var(--color-border-strong)] active:shadow-none';

/** The key a button answers to, drawn on it. */
export function KeyMark({ children }: { children: ReactNode }) {
  return (
    <kbd aria-hidden className="rounded-micro px-1 font-mono text-caption leading-label opacity-55 ring-1 ring-current ring-inset">
      {children}
    </kbd>
  );
}

/** A button with its key: the key sits 10px after the label. */
export const KEYED = 'flex-none gap-2.5';

/**
 * How long the agent has been stopped, in whole minutes, its figure in amber, moving once a minute
 * while the stage shows it. A Claude Code session's start is when Atlas first saw it waiting, so it
 * says "over" that, and no age in the first minute.
 */
export function StopClock({ since, atLeast = false }: { since: number; atLeast?: boolean }) {
  const t = useTranslations('forYou');
  const locale = useLocale();
  const [now, setNow] = useState(() => Date.now());
  useTimeout(() => setNow(Date.now()), { at: now + 60_000 - (Math.max(0, now - since) % 60_000) });
  const waited = Math.max(0, now - since);
  // Under a minute, what is known is only that Atlas has just seen the session waiting.
  const justSeen = atLeast && waited < 60_000;
  return (
    <span data-testid="for-you-stop-clock" className="flex flex-none items-baseline gap-2">
      <span aria-hidden className="size-2 self-center rounded-full bg-[color:var(--workshop-watch)]" />
      <span className="whitespace-pre">
        {justSeen ? t('stoppedJustSeen') : (
          <AroundAge sentence={t(atLeast ? 'stoppedForAtLeast' : 'stoppedFor', { age: AGE_SLOT })}>
            <AgeFigure minutes={waited / 60_000} label={waitAge(waited, locale)} tone="watch" className="text-body-lg leading-body font-[var(--font-weight-emphasis)]" />
          </AroundAge>
        )}
      </span>
    </span>
  );
}
