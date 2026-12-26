import type { ReactNode } from 'react';
import { useFormatter, useLocale, useTranslations } from 'use-intl';

import { elapsedParts } from '@/shared/lib/agent-activity/elapsed';
import { cn } from '@/shared/lib/cn';
import { resolveLocaleDisplayName } from '@/shared/lib/locale-text/locale-display-name';
import type { GrayAreaSnapshot } from '../model/tauri-gray-area';
import { controlClass } from '@/shared/ui';
import { AuthoredText } from '@/shared/ui/authored-text/authored-text';

export const PRIMARY = 'text-body leading-body text-[color:var(--map-panel-text-primary)]';
export const SECONDARY = 'text-body leading-body text-[color:var(--map-panel-text-secondary)]';
export const NOTE = 'text-label leading-label text-[color:var(--map-panel-text-tertiary)]';
export const CODE = 'font-mono text-label leading-label';
export const DIVIDER = 'border-[color:var(--map-panel-divider)]';
/** One well for every piece of text quoted as it stands. */
export const WELL = 'rounded-chip bg-[color:var(--color-overlay-recessed)]';
/** A row across the whole panel, which owns no corners of its own. */
export const PANEL_ROW = 'rounded-none hover:bg-[color:var(--map-panel-row-hover)]';
/** Links and the small acts that sit in a line of text. */
export const TEXT_ACT = controlClass({
  shape: 'link', size: 'md', scope: 'panel', tone: 'secondary', hoverInk: 'strong',
  className: 'whitespace-nowrap underline decoration-[color:var(--color-border-strong)] underline-offset-[3px]',
});

type Words = ReturnType<typeof useTranslations<'grayArea'>>;

/** A stretch of time, in the two units that matter. */
export function elapsedText(t: Words, milliseconds: number): string {
  const { hours, minutes, seconds } = elapsedParts(milliseconds);
  if (hours > 0) return t('elapsedHours', { hours, minutes });
  return minutes > 0 ? t('elapsedMinutes', { minutes, seconds }) : t('elapsedSeconds', { seconds });
}

/** A check that ends sooner says only that it runs. */
const SAYS_HOW_LONG_AFTER_MS = 3_000;
export function checkingLabel(t: Words, checkingFor: number): string {
  return checkingFor < SAYS_HOW_LONG_AFTER_MS ? t('checking') : t('checkingFor', { elapsed: elapsedText(t, checkingFor) });
}

/** Why the dates of the documents and the code were not compared. */
const UNCOMPARED = { 'code-without-history': 'codeWithoutHistory', 'documents-without-history': 'documentsWithoutHistory', unread: 'unread' } as const;

/** What the check could not tell for want of a date; nothing where every concept had its two. */
export function DatesNote({ coverage, className }: { coverage: GrayAreaSnapshot['coverage']; className?: string }) {
  const t = useTranslations('grayArea');
  const { dates, undated } = coverage;
  if (dates === 'compared' && undated === 0) return null;
  return <span data-testid="gray-area-dates" className={cn('break-keep', className)}>{dates === 'compared' ? t('undated', { count: undated }) : t(`dates.${UNCOMPARED[dates]}`)}</span>;
}

/** A sentence of a document, its marks read as words. */
export function DocumentText({ text, className }: { text: string; className?: string }) {
  return <p className={cn('break-words break-keep', className)}><AuthoredText text={text} codeClassName={CODE} /></p>;
}

/** The first sentence, for a row that has room for one. */
export function firstSentence(text: string, locale: string): string {
  const [first] = new Intl.Segmenter(locale, { granularity: 'sentence' }).segment(text);
  return first?.segment.trim() ?? text;
}

/** A path that breaks after a slash, not inside a name. */
export function PathText({ path, className }: { path: string; className?: string }) {
  const parts = path.split('/');
  return (
    <span className={cn(CODE, 'break-words', className)}>
      {parts.map((part, index) => (
        <span key={index}>{part}{index < parts.length - 1 ? <>/<wbr /></> : null}</span>
      ))}
    </span>
  );
}

/** What each concept is called here: its own name in this language, else what the map calls it. */
export function useConceptNames(snapshot: GrayAreaSnapshot | null, nameOf: (slug: string) => string) {
  const locale = useLocale();
  return (slug: string) => {
    const node = snapshot?.nodes.find((row) => row.slug === slug);
    return node ? resolveLocaleDisplayName(node.names, locale, node.title) : nameOf(slug);
  };
}

/** Dates as this panel says them: a day, with its year when that is another one. */
export function useDays() {
  const format = useFormatter();
  const t = useTranslations('grayArea');
  const day = (at: string) => {
    const date = new Date(at);
    const sameYear = date.getFullYear() === new Date().getFullYear();
    return format.dateTime(date, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
  };
  const time = (at: string) => format.dateTime(new Date(at), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const moment = (at: string) =>
    new Date(at).toDateString() === new Date().toDateString() ? t('today', { time: time(at) }) : `${day(at)} ${time(at)}`;
  return { day, moment };
}

/** Whole calendar days from one moment to a later one, on this computer's clock. */
export function daysBetween(from: string, to: string): number {
  const dayOf = (at: string) => {
    const date = new Date(at);
    return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  };
  return Math.max(0, Math.round((dayOf(to) - dayOf(from)) / 86_400_000));
}

/** A label over its content; `side` stands at the right end of the label's line. */
export function Section({ label, side, children }: { label: ReactNode; side?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-1.5">
      <div className="flex min-h-4 items-center justify-between gap-3">
        <p className={NOTE}>{label}</p>
        {side}
      </div>
      {children}
    </section>
  );
}
