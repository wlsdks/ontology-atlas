import { useMemo, useState } from 'react';
import { useTranslations } from 'use-intl';

import type { RecentChange } from '@/shared/contract/wiki';
import { cn } from '@/shared/lib/cn';
import { Link } from '@/shared/ui/routing/link';

import { lineForms, strokesPath } from '../model/code-strokes';
import { keyOfPlace, type WikiPart } from '../model/parts';
import { recentDays, type RecentDay } from '../model/recent-days';
import { wrapOf, type WikiWords } from './use-wiki-words';

/** How many parts a day shows before its rest is asked for: the newest day, and every one before it. */
const NEWEST_DAY_ROWS = 4;
const DAY_ROWS = 3;

/** The first screen: the newest changes that said why, each with the code it wrote. */
export function RecentPage({ recent, parts, nowMs, words }: { recent: readonly RecentChange[]; parts: ReadonlyMap<string, WikiPart>; nowMs: number; words: WikiWords }) {
  const t = useTranslations('wikiParts.first');
  const days = useMemo(() => recentDays(recent, nowMs), [recent, nowMs]);
  const mostLines = Math.max(1, ...recent.map(({ change }) => change.lines));
  return (
    <article data-testid="wiki-recent">
      <h1 className="text-balance text-display leading-display font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t('title')}</h1>
      <p className="mt-1.5 max-w-160 text-pretty text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{t('lede')}</p>
      {days.length === 0 ? <p data-testid="wiki-recent-quiet" className="mt-7 max-w-160 text-pretty text-body-lg leading-body-lg text-[color:var(--color-text-tertiary)]">{t('quiet')}</p> : null}
      {days.map((day, at) => (
        <Day key={day.ago} day={day} isNewest={at === 0} parts={parts} mostLines={mostLines} words={words} />
      ))}
    </article>
  );
}

function Day({ day, isNewest, parts, mostLines, words }: { day: RecentDay; isNewest: boolean; parts: ReadonlyMap<string, WikiPart>; mostLines: number; words: WikiWords }) {
  const t = useTranslations('wikiParts.first');
  const [isWhole, setWhole] = useState(false);
  const few = isNewest ? NEWEST_DAY_ROWS : DAY_ROWS;
  // One more row takes the place of the press that would show it.
  const shown = isWhole || day.changes.length <= few + 1 ? day.changes : day.changes.slice(0, few);
  const left = day.changes.length - shown.length;
  return (
    <section className={isNewest ? 'mt-5.5' : 'mt-5'}>
      <h2 className="pb-2 text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-secondary)]">{words.dayHead(day)}</h2>
      <ul className="flex flex-col gap-2">
        {shown.map((one) => (
          <li key={keyOfPlace(one.part)}><Changed one={one} name={parts.get(keyOfPlace(one.part))?.name ?? keyOfPlace(one.part)} mostLines={mostLines} words={words} /></li>
        ))}
      </ul>
      {left > 0 ? (
        <button
          type="button"
          data-testid="wiki-day-more"
          onClick={() => setWhole(true)}
          className="mt-1 rounded-chip py-1 pl-48 text-left text-body leading-body text-[color:var(--color-indigo-accent)] outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)] @max-[900px]/wiki:pl-32"
        >
          {t('more', { count: left })}
        </button>
      ) : null}
    </section>
  );
}

const PICTURE = { width: 152, inset: 8, tallest: 88, least: 5 };
const STROKES = { step: 2.4, thickest: 1.2 };

function Changed({ one: { part, change }, name, mostLines, words }: { one: RecentChange; name: string; mostLines: number; words: WikiWords }) {
  const file = words.mostIn(change.files);
  return (
    <Link
      to="/$locale/library/"
      search={{ part: keyOfPlace(part), change: change.commit }}
      data-testid="wiki-recent-change"
      data-part={keyOfPlace(part)}
      className="flex gap-7 rounded-card bg-[color:var(--color-overlay-2)] py-3.5 pl-3 pr-5 outline-none transition-colors duration-[var(--motion-fast)] hover:bg-[color:var(--color-overlay-3)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)] @max-[900px]/wiki:gap-5"
    >
      <CodePicture shapes={change.shapes} share={change.lines / mostLines} />
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-baseline gap-2.5">
          <span className="min-w-0 truncate text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{name}</span>
          {file ? <span className="min-w-0 truncate font-mono text-code leading-code text-[color:var(--color-text-tertiary)]">{file}</span> : null}
        </span>
        <span className={cn('block max-w-160 text-pretty text-body-lg leading-body-lg text-[color:var(--color-text-primary)]', wrapOf(change.title))}>{change.title}</span>
        {change.lead ? <span className={cn('line-clamp-3 max-w-160 text-pretty text-body-lg leading-body-lg text-[color:var(--color-text-tertiary)]', wrapOf(change.lead))}>{change.lead}</span> : null}
      </span>
    </Link>
  );
}

/** The code a change wrote, as tall as its share of the largest on the screen. */
function CodePicture({ shapes, share }: { shapes: readonly number[]; share: number }) {
  const height = Math.max(PICTURE.least, Math.round(PICTURE.tallest * share));
  const path = useMemo(() => strokesPath(lineForms(shapes), { ...STROKES, left: PICTURE.inset, width: PICTURE.width - 2 * PICTURE.inset, height }), [shapes, height]);
  return (
    <svg aria-hidden viewBox={`0 0 ${PICTURE.width} ${height}`} className={cn('mt-1 h-auto w-[var(--wiki-code-w)] flex-none self-start @max-[900px]/wiki:w-24')}>
      <path d={path} className="fill-[color:var(--color-text-secondary)]" />
    </svg>
  );
}
