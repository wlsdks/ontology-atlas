import { useMemo } from 'react';
import { useTranslations } from 'use-intl';

import { OPENED_FROM_NEEDS_YOU } from '@/entities/docs-vault';
import { resolveNodeDocument } from '@/entities/knowledge-graph';
import { topologyFocusAddress } from '@/entities/project';
import { useOntologyInsight } from '@/features/vault-ontology';
import { cn } from '@/shared/lib/cn';
import { textPressClass } from '@/shared/ui/controls/text-press';
import { Link } from '@/shared/ui/routing/link';
import { AskedDocument, useAskedDocument, type DocumentAnswerMarks } from '@/widgets/docs-vault';

import type { AnswerSection } from '../model/answer-turn';
import { documentAddress } from '../model/for-you-row-address';
import { MONO, PRIMARY, TERTIARY } from './stage-parts';

/** The reader's text on the item's own column, without the gutter and the head of the document's page. */
const ON_THE_COLUMN = '[--measure-doc-column:100%] [--measure-prose:100%] [&>*]:mx-0 [&>*]:px-0 [&>*]:py-0 [&_article>:first-child]:mt-0';

/** The document an item is about, under its rule: its name, its file and the ways to it, then the text whole. */
export function DocumentBehind({ slug, name, label, section = null, answers, onPainted }: {
  slug: string;
  name: string;
  label: string;
  /** The list an answer went into, where the document's own page opens. */
  section?: AnswerSection | null;
  answers: DocumentAnswerMarks | null;
  onPainted?: () => void;
}) {
  const t = useTranslations('askedDocument');
  const doc = useAskedDocument(slug);
  const { insight } = useOntologyInsight();
  const nodeId = useMemo(() => insight?.nodes.find((node) => resolveNodeDocument(node).ownSlug === slug)?.id ?? null, [insight, slug]);
  return (
    <>
      <header data-testid="for-you-document-head">
        <p className={cn('mb-1.5 text-body leading-body', TERTIARY)}>{label}</p>
        <div className="flex min-w-0 items-baseline gap-3">
          <h3 title={name} className={cn('min-w-0 truncate text-title font-[var(--font-weight-strong)]', PRIMARY)}>{name}</h3>
          <span title={`${slug}.md`} className={cn('min-w-0 flex-1 truncate', MONO, TERTIARY)}>{slug}.md</span>
          <Link {...documentAddress(slug, section)} data-testid="for-you-open-document" aria-label={t('openDocumentLabel', { concept: name })} className={textPressClass({ lead: true })}>{t('openDocument')}</Link>
          {nodeId === null ? null : <Link {...topologyFocusAddress(nodeId)} data-testid="for-you-show-on-map" aria-label={t('showOnMapLabel', { concept: name })} className={textPressClass({ lead: true })}>{t('showOnMap')}</Link>}
        </div>
      </header>
      {doc ? <div className="mt-3.5"><AskedDocument key={slug} doc={doc} via={OPENED_FROM_NEEDS_YOU} answers={answers} titleDrawnAbove onBodyPainted={onPainted} className={ON_THE_COLUMN} /></div> : null}
    </>
  );
}
