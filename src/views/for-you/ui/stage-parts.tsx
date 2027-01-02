import { useRef, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';
import { scrollEdgeMask, useScrollEdges } from '@/shared/lib/overlays/use-scroll-edges';
import { useTimeout } from '@/shared/lib/scheduling/use-timeout';
import { controlClass } from '@/shared/ui/control-class';

import { waitAge, type ForYouRow } from '../model/for-you-row';
import { RowGlyph } from './row-glyph';

export const TERTIARY = 'text-[color:var(--color-text-tertiary)]';
export const SECONDARY = 'text-[color:var(--color-text-secondary)]';
export const PRIMARY = 'text-[color:var(--color-text-primary)]';
export const MONO = 'font-mono text-label leading-label';

/** A button with its key beside its words. */
export const KEYED = 'flex-none gap-2.5';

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
export function PaneScroll({ focusable = false, scrollKey = null, className, children }: { focusable?: boolean; /** Names the pane's place, kept while it is out of sight. */ scrollKey?: string | null; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const edges = useScrollEdges(ref);
  const kept = useKeptScroll(scrollKey, ref);
  return (
    <div
      ref={kept}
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

/** The one column of every item, in the middle of the sheet. */
const COLUMN = 'mx-auto w-full max-w-[47.5rem]';
const SIDES = 'px-[var(--for-you-pad)]';

/**
 * One open item: who or what asks, the ask and its answer stay in view, and `behind` scrolls under
 * the line. In a window too short for both the whole item scrolls, so nothing is ever cut off.
 */
export function StageItem({ testId, isDocument = false, scrollKey, behind, children }: {
  testId: string;
  /** Its document fills the sheet to the foot, so the ask starts at the sheet's top; a short item stands lower. */
  isDocument?: boolean;
  scrollKey?: string | null;
  behind: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div data-testid={testId} className="atlas-scroll-quiet flex min-h-0 flex-1 flex-col overflow-y-auto">
      {children ? (
        <div className={cn('flex-none', isDocument ? 'pt-7' : 'pt-[var(--for-you-top)]', SIDES)}>
          <div className={COLUMN}>
            {children}
            {behind ? <div className="mt-6 border-t border-[color:var(--color-divider)]" /> : null}
          </div>
        </div>
      ) : null}
      {behind ? (
        <PaneScroll focusable scrollKey={scrollKey} className={cn('min-h-32 flex-1 pb-10', children ? 'pt-5' : 'pt-7', SIDES)}>
          <div className={COLUMN}>{behind}</div>
        </PaneScroll>
      ) : null}
    </div>
  );
}

/** An item that is no document: the ask, the exact thing it is about, both answers, then the facts. */
export function StageCard({ head, ask, about, foot, children }: { head: ReactNode; ask: ReactNode; about?: ReactNode; foot: ReactNode; children?: ReactNode }) {
  return (
    <StageItem testId="for-you-card" behind={children}>
      {head}
      <StageAsk>{ask}</StageAsk>
      {/* However long the thing asked about, its answers stay in view under it. */}
      {about ? <PaneScroll focusable className="mt-4 max-h-[40cqh]">{about}</PaneScroll> : null}
      <div data-testid="for-you-foot" className="mt-4.5">{foot}</div>
    </StageItem>
  );
}

/** Who or what asks, and how long it has waited: at the right, or on a line of its own where a task's name needs the width. */
export function StageHead({ kind, name, detail, isAnswered, children }: { kind: ForYouRow['kind']; name: ReactNode; detail?: string; isAnswered?: boolean; children?: ReactNode }) {
  return (
    <div data-testid="for-you-who" className={cn('flex min-h-5 min-w-0 flex-wrap gap-y-1 text-body leading-body', SECONDARY)}>
      <span className="flex min-w-0 flex-auto gap-2.5">
        <span className="grid h-5 flex-none place-items-center"><RowGlyph kind={kind} isAnswered={isAnswered} /></span>
        <span className={cn('truncate', detail ? 'flex-none' : 'min-w-0')}>{name}</span>
        {detail ? <span className={cn('min-w-0 [overflow-wrap:anywhere]', TERTIARY)}>{detail}</span> : null}
      </span>
      {children ? <span className={cn('flex min-w-0 items-center gap-4 pl-6.5 tabular-nums', TERTIARY)}>{children}</span> : null}
    </div>
  );
}

/** What is asked of the person, in the asker's own words wherever there are any. */
export function StageAsk({ testId = 'for-you-ask', quiet = false, children }: { testId?: string; quiet?: boolean; children: ReactNode }) {
  return (
    <h2 data-testid={testId} className={cn('mt-3 text-pretty break-keep text-question font-[var(--font-weight-emphasis)] transition-colors duration-[var(--motion-fast)] [overflow-wrap:anywhere]', quiet ? SECONDARY : PRIMARY)}>
      {children}
    </h2>
  );
}

/** The exact thing an ask is about: the command, the file. */
export function StageInset({ children }: { children: ReactNode }) {
  return (
    <div data-testid="for-you-artifact" className="rounded-card bg-[color:var(--color-canvas)] px-4.5 py-3.5">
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

/** Facts about the ask, one per row over a divider. */
export function FactRows({ facts }: { facts: readonly Fact[] }) {
  if (facts.length === 0) return null;
  return (
    <dl className="text-body leading-body">
      {facts.map((fact) => (
        <div key={fact.id} data-testid={`for-you-fact-${fact.id}`} className="grid grid-cols-[5.5rem_minmax(0,1fr)] border-b border-[color:var(--color-divider)] py-[11px]">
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
export function StageAct({ action, children }: { action: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center gap-4">
      {action}
      <p className={cn('min-w-0 break-keep text-body leading-body', TERTIARY)}>{children}</p>
    </div>
  );
}

/** A quiet way on or out, in the size of the words beside the buttons. */
export const ACT_LINK = controlClass({ shape: 'link', size: 'lg', tone: 'secondary', hoverInk: 'strong', className: 'flex-none underline decoration-[color:var(--color-border-strong)] underline-offset-4' });

/**
 * How long the agent has been stopped, in whole minutes, moving once a minute while the stage shows
 * it, and no age in the first minute. A Claude Code session's start is when Atlas first saw it
 * waiting, so it says "over" that.
 */
export function StopClock({ since, atLeast = false }: { since: number; atLeast?: boolean }) {
  const t = useTranslations('forYou');
  const locale = useLocale();
  const [now, setNow] = useState(() => Date.now());
  useTimeout(() => setNow(Date.now()), { at: now + 60_000 - (Math.max(0, now - since) % 60_000) });
  const waited = Math.max(0, now - since);
  return (
    <span data-testid="for-you-stop-clock" className="flex-none">
      {waited < 60_000 ? t(atLeast ? 'stoppedJustSeen' : 'stoppedJustNow') : t(atLeast ? 'stoppedForAtLeast' : 'stoppedFor', { age: waitAge(waited, locale) })}
    </span>
  );
}
