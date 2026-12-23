import { useMemo, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { formatSourceBytes, type LibrarySourceRow, type VaultDoc } from '@/entities/docs-vault';
import { recentDeskPages } from '@/features/library';
import { controlClass } from '@/shared/ui/control-class';
import { wikiDayText } from '../../../model/index-column/wiki-day-text';
import { DeskNameRow } from './DeskNameRow';

const RECENT_ROWS = 6;
const UNWRITTEN_ROWS = 3;

const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/** Before a search: the pages written most recently, in their own words, then the sources no page was written from. */
export function DeskEntry({ docs, listingVersion, sources, onOpenWiki, onOpenSource, onShowSources }: {
  docs: readonly VaultDoc[];
  /** Changes whenever a page or source is added, removed or rewritten; the lists recompute only then. */
  listingVersion: string;
  sources: readonly LibrarySourceRow[];
  onOpenWiki: (slug: string) => void;
  onOpenSource: (path: string) => void;
  onShowSources: () => void;
}) {
  const t = useTranslations('library');
  const locale = useLocale();
  const [nowMs] = useState(() => Date.now());
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `listingVersion` stands for `docs`: a new array of the same files must not re-scan a large wiki.
  const recent = useMemo(() => recentDeskPages(docs, RECENT_ROWS), [listingVersion]);
  const unwritten = useMemo(() => sources.filter((source) => source.state === 'not-compiled'), [sources]);

  return <div data-testid="question-desk-entry" className="flex flex-col gap-10">
    {recent.length > 0 ? <section aria-labelledby="question-desk-recent-title" data-testid="question-desk-recent">
      <SectionTitle id="question-desk-recent-title">{t('questionDesk.recentTitle')}</SectionTitle>
      <ul className="mt-2.5">
        {recent.map((page) => <li key={page.slug} className="border-t border-[color:var(--color-divider)]">
          <button type="button" onClick={() => onOpenWiki(page.slug)} data-testid={`question-desk-recent-${page.slug}`}
            className="group flex w-full min-w-0 flex-col gap-1 py-3.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--color-indigo-focus-ring)]">
            <span className="flex min-w-0 items-baseline gap-4">
              <span title={page.title} className="min-w-0 flex-1 truncate text-body-lg font-[var(--font-weight-emphasis)] leading-body-lg text-[color:var(--color-text-primary)] underline decoration-transparent underline-offset-4 transition-colors group-hover:decoration-[color:var(--color-border-strong)]">{page.title}</span>
              <span className="flex-none text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{wikiDayText(page.writtenAtMs, nowMs, locale, t) ?? ''}</span>
            </span>
            {page.summary ? <span className="line-clamp-2 text-body leading-body text-pretty text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">{page.summary}</span> : null}
            {page.sourcePaths.length > 0 ? <span className="truncate text-label leading-label text-[color:var(--color-text-tertiary)]">{page.sourcePaths.map(fileName).join(', ')}</span> : null}
          </button>
        </li>)}
      </ul>
    </section> : null}
    {unwritten.length > 0 ? <section aria-labelledby="question-desk-unwritten-title" data-testid="question-desk-unwritten">
      <SectionTitle id="question-desk-unwritten-title" count={unwritten.length.toLocaleString(locale)}>{t('questionDesk.unwrittenTitle')}</SectionTitle>
      <ul className="mt-2.5">
        {unwritten.slice(0, UNWRITTEN_ROWS).map((source) => <DeskNameRow key={source.path} name={source.name} meta={formatSourceBytes(source.bytes)}
          testId={`question-desk-unwritten-${source.path}`} onPress={() => onOpenSource(source.path)} />)}
      </ul>
      {unwritten.length > UNWRITTEN_ROWS ? <button type="button" onClick={onShowSources} data-testid="question-desk-all-sources"
        className={controlClass({ shape: 'link', size: 'md', tone: 'secondary', hoverInk: 'strong', className: 'mt-2 text-body underline decoration-[color:var(--color-border-strong)] underline-offset-4' })}>
        {t('questionDesk.showAll')}
      </button> : null}
    </section> : null}
  </div>;
}

/** The heading of a list on the desk, with how many it holds beside it. */
export function SectionTitle({ id, count = null, children }: { id: string; count?: ReactNode; children: ReactNode }) {
  return <div className="flex items-baseline gap-2">
    <h3 id={id} className="text-body font-[var(--font-weight-strong)] leading-body text-[color:var(--color-text-primary)]">{children}</h3>
    {count !== null ? <span className="text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{count}</span> : null}
  </div>;
}
