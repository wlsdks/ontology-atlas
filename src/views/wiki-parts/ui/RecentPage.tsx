import { useMemo, useState } from 'react';
import { useTranslations } from 'use-intl';

import type { RecentChange } from '@/shared/contract/wiki';
import { cn } from '@/shared/lib/cn';
import { Link } from '@/shared/ui/routing/link';

import { keyOfPlace, type WikiPart } from '../model/parts';
import { recentDays, type RecentDay } from '../model/recent-days';
import { HistoryIsCut } from './HistoryIsCut';
import { Words } from './Words';
import { wrapOf, type WikiWords } from './use-wiki-words';

/** How many parts a day shows before its rest is asked for: the newest day, and every one before it. */
const NEWEST_DAY_ROWS = 4;
const DAY_ROWS = 3;
const COLUMNS = 'grid grid-cols-[216px_minmax(0,1fr)] gap-x-8 @max-[900px]/wiki:grid-cols-[168px_minmax(0,1fr)] @max-[900px]/wiki:gap-x-5';

/** The first screen: the newest changes that said why, each beside the part it changed. */
export function RecentPage({ recent, isCut, parts, nowMs, words }: { recent: readonly RecentChange[]; isCut: boolean; parts: ReadonlyMap<string, WikiPart>; nowMs: number; words: WikiWords }) {
  const t = useTranslations('wikiParts.first');
  const days = useMemo(() => recentDays(recent, nowMs), [recent, nowMs]);
  return (
    <article data-testid="wiki-recent">
      <h1 className="text-balance text-display leading-display font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t('title')}</h1>
      <p className="mt-1.5 max-w-160 text-pretty text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{t('lede')}</p>
      {days.length === 0 && isCut ? <HistoryIsCut className="mt-7 max-w-160 text-pretty text-body-lg leading-body-lg text-[color:var(--color-text-tertiary)]" /> : days.length === 0 ? <p data-testid="wiki-recent-quiet" className="mt-7 max-w-160 text-pretty text-body-lg leading-body-lg text-[color:var(--color-text-tertiary)]">{t('quiet')}</p> : null}
      {days.map((day, at) => (
        <Day key={day.ago} day={day} isNewest={at === 0} parts={parts} words={words} />
      ))}
    </article>
  );
}

function Day({ day, isNewest, parts, words }: { day: RecentDay; isNewest: boolean; parts: ReadonlyMap<string, WikiPart>; words: WikiWords }) {
  const t = useTranslations('wikiParts.first');
  const [isWhole, setWhole] = useState(false);
  const few = isNewest ? NEWEST_DAY_ROWS : DAY_ROWS;
  // One more row takes the place of the press that would show it.
  const shown = isWhole || day.changes.length <= few + 1 ? day.changes : day.changes.slice(0, few);
  const left = day.changes.length - shown.length;
  return (
    <section>
      <h2 className="pb-2.5 pt-6 text-title leading-title font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{words.dayHead(day)}</h2>
      <ul>
        {shown.map((one) => (
          <li key={keyOfPlace(one.part)} className="border-t border-[color:var(--color-divider)]"><Changed one={one} name={parts.get(keyOfPlace(one.part))?.name ?? keyOfPlace(one.part)} words={words} /></li>
        ))}
      </ul>
      {left > 0 ? (
        <div className={cn(COLUMNS, 'border-t border-[color:var(--color-divider)] pt-2')}>
          <button
            type="button"
            data-testid="wiki-day-more"
            onClick={() => setWhole(true)}
            className="col-start-2 -ml-1.5 justify-self-start rounded-chip px-1.5 py-1 text-left text-body leading-body text-[color:var(--color-indigo-accent)] outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]"
          >
            {t('more', { count: left })}
          </button>
        </div>
      ) : null}
    </section>
  );
}

function Changed({ one: { part, change }, name, words }: { one: RecentChange; name: string; words: WikiWords }) {
  const file = words.mostIn(change.files);
  return (
    <Link
      to="/$locale/library/"
      search={{ part: keyOfPlace(part), change: change.commit }}
      data-testid="wiki-recent-change"
      data-part={keyOfPlace(part)}
      className={cn(COLUMNS, '-mx-3 rounded-chip px-3 pb-3.5 pt-3.25 text-body-lg leading-body-lg outline-none transition-colors duration-[var(--motion-fast)] hover:bg-[color:var(--color-overlay-1)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]')}
    >
      <span className="min-w-0">
        <span className="block font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">{name}</span>
        {file ? <span title={file} className="mt-px block truncate font-mono text-code leading-code text-[color:var(--color-text-tertiary)]">{file}</span> : null}
      </span>
      <span className="min-w-0">
        <span className={cn('block max-w-160 text-pretty font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]', wrapOf(change.title))}><Words text={change.title} /></span>
        {change.lead ? <span className={cn('mt-0.5 line-clamp-2 max-w-160 text-pretty text-[color:var(--color-text-secondary)]', wrapOf(change.lead))}><Words text={change.lead} /></span> : null}
      </span>
    </Link>
  );
}
