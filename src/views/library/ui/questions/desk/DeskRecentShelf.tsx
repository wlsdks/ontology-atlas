import { useMemo } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import type { LibrarySourceRow, VaultDoc } from '@/entities/docs-vault';
import { changedPageSources, type DeskRecentPage } from '@/features/library';
import { Sheet } from '@/shared/ui/marks/sheet';
import { StateBadge } from '../../index-column/StateBadge';
import { wikiDayText } from '../../../model/index-column/wiki-day-text';

interface ShelfCard {
  page: DeskRecentPage;
  /** The first cited source as the folder lists it, else the tail of its path; null for a page citing none. */
  firstSource: { name: string; format: string } | null;
  sourceChanged: boolean;
}

/**
 * The newest wiki pages as cards, two to a row where the column allows: each shows the page's own
 * sentence of what it is about, the file it was written from, and whether that file changed since.
 * Cards in a row share one height, so a short summary keeps the space of two lines.
 */
export function DeskRecentShelf({ recent, docs, sources, hashes, nowMs, onOpenWiki }: {
  recent: readonly DeskRecentPage[];
  docs: readonly VaultDoc[];
  sources: readonly LibrarySourceRow[];
  hashes: ReadonlyMap<string, string>;
  nowMs: number;
  onOpenWiki: (slug: string) => void;
}) {
  const t = useTranslations('library');
  const locale = useLocale();
  const cards = useMemo((): ShelfCard[] => {
    const bySlug = new Map(docs.map((doc) => [doc.slug, doc]));
    const byPath = new Map(sources.map((source) => [source.path, source]));
    return recent.map((page) => {
      const [firstPath] = page.sourcePaths;
      const listed = firstPath === undefined ? undefined : byPath.get(firstPath);
      const name = listed?.name ?? firstPath?.slice(firstPath.lastIndexOf('/') + 1) ?? null;
      const frontmatter = bySlug.get(page.slug)?.frontmatter;
      return {
        page,
        firstSource: name === null ? null : { name, format: listed?.format ?? name.slice(name.lastIndexOf('.') + 1) },
        sourceChanged: frontmatter ? changedPageSources(frontmatter, hashes).length > 0 : false,
      };
    });
  }, [docs, hashes, recent, sources]);

  return <section aria-labelledby="question-desk-recent-title" data-testid="question-desk-recent" className="mt-8 first:mt-0">
    <h3 id="question-desk-recent-title" className="mb-3 text-body font-[var(--font-weight-strong)] leading-body text-[color:var(--color-text-primary)]">
      {t('questionDesk.recentTitle')}
    </h3>
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-3">
      {cards.map(({ page, firstSource, sourceChanged }) => {
        const more = Math.max(0, page.sourcePaths.length - 1);
        const day = wikiDayText(page.writtenAtMs, nowMs, locale, t);
        return <li key={page.slug} className="flex">
          <button type="button" onClick={() => onOpenWiki(page.slug)} data-testid={`question-desk-recent-${page.slug}`}
            data-source-changed={sourceChanged || undefined}
            className="group flex w-full min-w-0 flex-col gap-3 rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] p-4 text-left transition-colors hover:border-[color:var(--color-border-strong)] hover:bg-[color:var(--color-overlay-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--color-indigo-focus-ring)]">
            <span className="flex min-w-0 items-start gap-3">
              <Sheet variant="page" name={page.title} format={firstSource?.format ?? null} />
              <span className="min-w-0 flex-1">
                <span title={page.title} className="block truncate text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
                  {page.title}
                </span>
                <span className="mt-1 line-clamp-2 min-h-[calc(2*var(--leading-body))] text-body leading-body text-pretty text-[color:var(--color-text-secondary)]">
                  {page.summary ?? ''}
                </span>
              </span>
            </span>
            <span className="mt-auto flex min-w-0 items-center gap-2 text-label leading-label text-[color:var(--color-text-tertiary)]">
              {firstSource ? <span className="min-w-0 truncate">{t('sourcesHome.recent.from', { source: firstSource.name, more })}</span> : null}
              {firstSource && day ? <span aria-hidden className="flex-none">·</span> : null}
              {day ? <span className="flex-none tabular-nums">{day}</span> : null}
              {sourceChanged ? <span className="ml-auto flex-none"><StateBadge tone="warning">{t('questionDesk.sourceChanged')}</StateBadge></span> : null}
            </span>
          </button>
        </li>;
      })}
    </ul>
  </section>;
}
