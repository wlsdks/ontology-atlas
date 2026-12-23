import { useMemo, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { formatSourceBytes, type LibrarySourceRow, type VaultDoc } from '@/entities/docs-vault';
import { deskPages } from '@/features/library';
import { nameOrder } from '@/shared/lib/locale-text/text-order';
import { Button } from '@/shared/ui';
import { SectionTitle } from './DeskEntry';
import { DeskNameRow } from './DeskNameRow';

const NAMES_SHOWN = 12;
/** One press adds at most this many rows, so a folder of ten thousand files stays quick. */
const NAMES_ADDED = 200;

/**
 * A search that found nothing: what to try at once, the two things that would find more, then every
 * page and source by name, so a person goes on without setting anything up.
 */
export function DeskNoMatch({ byMeaning, coverageInfo, notice, changedLeftOut, meaningOffer, agentOffer, docs, sources, onOpenWiki, onOpenSource }: {
  /** Whether meaning was searched too, so the heading claims no less than what was tried. */
  byMeaning: boolean;
  coverageInfo: ReactNode;
  notice: ReactNode;
  /** Passages of changed files a search by meaning left out. */
  changedLeftOut: number;
  meaningOffer: ReactNode;
  agentOffer: ReactNode;
  docs: readonly VaultDoc[];
  sources: readonly LibrarySourceRow[];
  onOpenWiki: (slug: string) => void;
  onOpenSource: (path: string) => void;
}) {
  const t = useTranslations('library.questionDesk');
  const locale = useLocale();
  const [shown, setShown] = useState(NAMES_SHOWN);
  const pages = useMemo(() => deskPages(docs).toSorted((a, b) => nameOrder(locale)(a.title, b.title)), [docs, locale]);
  const files = useMemo(() => sources.toSorted((a, b) => nameOrder(locale)(a.path, b.path)), [locale, sources]);
  const total = pages.length + files.length;
  const rest = Math.max(0, total - shown);

  return <section data-testid="question-desk-unknown">
    <div className="flex min-w-0 items-center gap-1.5">
      <h3 aria-live="polite" className="text-title font-[var(--font-weight-strong)] leading-title text-[color:var(--color-text-primary)]">{t(byMeaning ? 'noMatchBothTitle' : 'noMatchTitle')}</h3>
      {coverageInfo}
    </div>
    <p className="mt-1.5 text-body-lg leading-body-lg text-[color:var(--color-text-secondary)] [word-break:keep-all]">
      {t('noMatchBody')}{changedLeftOut > 0 ? ` ${t('meaning.staleDroppedSentence', { count: changedLeftOut })}` : ''}
    </p>
    {notice}
    {meaningOffer || agentOffer ? <div className="mt-5 flex flex-col gap-2.5">
      {meaningOffer ? <div className="flex min-w-0 items-center gap-4">{meaningOffer}</div> : null}
      {agentOffer}
    </div> : null}
    {total > 0 ? <div className="mt-10" data-testid="question-desk-names">
      <SectionTitle id="question-desk-names-title" count={t('namesCount', { pages: pages.length, sources: files.length })}>{t('namesTitle')}</SectionTitle>
      <ul aria-labelledby="question-desk-names-title" className="mt-2.5">
        {pages.slice(0, shown).map((page) => <DeskNameRow key={page.slug} name={page.title} meta={t('wikiPage')}
          testId={`question-desk-name-${page.slug}`} onPress={() => onOpenWiki(page.slug)} />)}
        {files.slice(0, Math.max(0, shown - pages.length)).map((source) => <DeskNameRow key={source.path} name={source.name} meta={formatSourceBytes(source.bytes)}
          testId={`question-desk-name-${source.path}`} onPress={() => onOpenSource(source.path)} />)}
      </ul>
      {rest > 0 ? <Button size="sm" variant="outline" className="mt-2" data-testid="question-desk-names-more" onClick={() => setShown((now) => now + NAMES_ADDED)}>
        {rest <= NAMES_ADDED ? t('showAll') : t('showMore', { count: NAMES_ADDED })}
      </Button> : null}
    </div> : null}
  </section>;
}
