import { useRef, useState, type ReactNode, type Ref } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { scrollEdgeMask, useScrollEdges } from '@/shared/lib/overlays/use-scroll-edges';
import { useTimeout } from '@/shared/lib/scheduling/use-timeout';
import { controlClass } from '@/shared/ui/control-class';
import { AgeFigure } from '@/shared/ui/measure';

import { waitAge, type ForYouRow } from '../model/for-you-row';
import { RowGlyph } from './row-glyph';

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

/** Two halves of the stage: beside each other where its pane allows, on one edge whatever they hold. */
export const STAGE_HALVES =
  '@min-[1101px]/for-you:grid-cols-2 @min-[1101px]/for-you:gap-x-10 @min-[1421px]/for-you:gap-x-14 @min-[2000px]/for-you:grid-cols-[33rem_minmax(0,1fr)]';

/** The line between what is asked and what stands behind it. */
export const STAGE_RULE = 'mt-6 border-t border-[color:var(--color-divider)] @min-[1101px]/for-you:mt-8';

/** The one inset of every item: its headline stands in one place whichever row is open. */
const STAGE_SIDES = 'px-[var(--for-you-pad)]';
const STAGE_BEHIND = 'pt-6 pb-10 @min-[1101px]/for-you:pt-7';

/**
 * One open item: who or what asks, the ask and its answer stay in view, and `behind` scrolls under
 * the rule. In a window too short for both the whole item scrolls, so nothing is ever cut off.
 */
export function StageItem({ ref, testId, narrow = false, ruled = true, behind, children }: {
  ref?: Ref<HTMLDivElement>;
  testId: string;
  /** A short item keeps a line length a reader can follow. */
  narrow?: boolean;
  /** `false` where what stands behind begins with more of the answer. */
  ruled?: boolean;
  behind: ReactNode;
  children: ReactNode;
}) {
  const width = narrow ? 'max-w-[47.5rem]' : undefined;
  return (
    <div ref={ref} data-testid={testId} className="atlas-scroll-quiet flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className={cn('flex-none pt-[var(--for-you-top)]', STAGE_SIDES)}>
        <div className={width}>
          {children}
          {behind && ruled ? <div className={STAGE_RULE} /> : null}
        </div>
      </div>
      {behind ? (
        <PaneScroll focusable className={cn('min-h-32 flex-1', STAGE_BEHIND, STAGE_SIDES)}>
          <div className={width}>{behind}</div>
        </PaneScroll>
      ) : null}
    </div>
  );
}

/** An item that is no document: the ask, the exact thing it is about, both answers, then the facts. */
export function StageCard({ head, ask, about, foot, children }: { head: ReactNode; ask: ReactNode; about?: ReactNode; foot: ReactNode; children?: ReactNode }) {
  return (
    <StageItem testId="for-you-card" narrow behind={children}>
      {head}
      <StageAsk>{ask}</StageAsk>
      {/* However long the thing asked about, its answers stay in view under it. */}
      {about ? <PaneScroll focusable className="mt-6 max-h-[40cqh]">{about}</PaneScroll> : null}
      <div data-testid="for-you-foot" className="mt-6">{foot}</div>
    </StageItem>
  );
}

/** Who or what asks, and at the right how long it has waited or where it sits. */
export function StageHead({ kind, name, detail, children }: { kind: ForYouRow['kind']; name: ReactNode; detail?: string | null; children?: ReactNode }) {
  return (
    <div data-testid="for-you-who" className={cn('flex h-5 min-w-0 items-center gap-2.5 text-body leading-body', TERTIARY)}>
      <RowGlyph kind={kind} />
      <span className="min-w-0 truncate">
        <b className={cn('font-[var(--font-weight-signature)]', SECONDARY)}>{name}</b>
        {detail ? <> · {detail}</> : null}
      </span>
      {children ? <span className="ml-auto flex min-w-0 items-center gap-4 pl-3 tabular-nums">{children}</span> : null}
    </div>
  );
}

/** Past this many characters a headline steps down a size, so a long question still leaves the answer in view. */
const HEADLINE_MAX = 90;

/** What is asked of the person, in the asker's own words wherever there are any. */
export function StageAsk({ testId = 'for-you-ask', quiet = false, children }: { testId?: string; quiet?: boolean; children: ReactNode }) {
  const long = typeof children === 'string' && children.length > HEADLINE_MAX;
  return (
    <h2 data-testid={testId} className={cn('mt-4 text-balance break-keep font-[var(--font-weight-signature)] transition-colors duration-[var(--motion-fast)] [overflow-wrap:anywhere]', long ? 'text-display leading-hero' : 'text-hero leading-hero-lg', quiet ? SECONDARY : PRIMARY)}>
      {children}
    </h2>
  );
}

/** The exact thing an ask is about: the note, the command, the file. */
export function StageInset({ label, children }: { label?: ReactNode; children: ReactNode }) {
  return (
    <div data-testid="for-you-artifact" className="rounded-card bg-[color:var(--color-canvas)] px-4.5 pt-3.5 pb-4">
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
        <div key={fact.id} data-testid={`for-you-fact-${fact.id}`} className={cn('grid border-b border-[color:var(--color-divider)] py-3 last:border-b-0 last:pb-0', !ruled && 'first:pt-0', wide ? 'grid-cols-[7rem_minmax(0,1fr)]' : 'grid-cols-[6rem_minmax(0,1fr)]')}>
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

const linkOf = (size: 'md' | 'lg') =>
  controlClass({ shape: 'link', size, tone: 'secondary', hoverInk: 'strong', className: 'flex-none underline decoration-[color:var(--color-border-strong)] underline-offset-4' });
/** A quiet way out of the item: in its head, and beside a button, whose words it matches in size. */
export const STAGE_LINK = linkOf('md');
export const ACT_LINK = linkOf('lg');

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
