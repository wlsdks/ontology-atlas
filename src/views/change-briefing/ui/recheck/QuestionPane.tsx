import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { FileText } from 'lucide-react';
import { OPENED_FROM_REVIEW, docsVaultAddress } from '@/entities/docs-vault';
import { topologyFocusAddress } from '@/entities/project';
import { useVaultSessionIdentityScope } from '@/entities/vault-session';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';
import { textPressClass } from '@/shared/ui/controls/text-press';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import type { RecheckRow } from '../../model/recheck';
import { useCitedLines } from '../../model/use-cited-code';
import type { RecheckBoard } from '../../model/use-recheck-board';
import type { ReviewQueue } from '../../model/use-review-queue';
import { CodeQuestion } from './CodeQuestion';
import { DocumentQuestion } from './DocumentQuestion';

/** Whether the question is answered from the code beside its description; any other is answered from the document's own text. */
const isAboutCode = (row: RecheckRow) => row.reason === 'stale' || row.alsoMoved !== undefined;

/** The chosen concept, over the rest of the page: its document, or the code it was written from, with the question in it. */
export function QuestionPane({ queue, board }: { queue: ReviewQueue; board: RecheckBoard }) {
  const { key, row } = queue.question!;
  const read = useCitedLines(row.docSlug === null ? null : row);
  // The questions a press away are read ahead: a description that grew after it came would push the answers down.
  const [after, before] = [queue.beside(1)?.row, queue.beside(-1)?.row];
  useCitedLines(after?.docSlug == null ? null : after);
  useCitedLines(before?.docSlug == null ? null : before);
  const scroller = useKeptScroll(`${useVaultSessionIdentityScope()}:review-question:${key}`);
  const pane = useRef<HTMLElement>(null);
  const wasInPane = useRef(false);
  const intent = useFocusIntent();
  // An answer in a document's text leaves with that text, and the focus would fall to the page's start.
  useEffect(() => {
    if (wasInPane.current && document.activeElement === document.body) intent.focus(() => pane.current?.querySelector<HTMLElement>('[data-asked]'), { preventScroll: true });
  }, [intent, key]);
  const shared = { queue, board, ...read };
  return <article
    ref={pane}
    data-testid="review-question"
    data-reason={row.reason}
    data-heap={queue.heap?.name}
    onFocusCapture={() => { wasInPane.current = true; }}
    onBlurCapture={({ relatedTarget }) => { if (relatedTarget !== null) wasInPane.current = pane.current?.contains(relatedTarget) ?? false; }}
    className="@container/pane flex h-full min-w-0 flex-col"
  >
    <PaneHead row={row} />
    <div ref={scroller} data-testid="review-pane-scroll" className="atlas-scroll-quiet min-h-0 flex-1 overflow-y-auto [container-type:size] @max-[44rem]/pane:has-[[data-testid=review-code]]:scroll-pb-26">
      {isAboutCode(row) ? <CodeQuestion {...shared} /> : <DocumentQuestion key={key} {...shared} />}
    </div>
  </article>;
}

function PaneHead({ row }: { row: RecheckRow }): ReactNode {
  const reach = useTranslations('changeDigest.reach');
  return <header className="flex h-13 flex-none items-center gap-3 border-b border-[color:var(--color-divider)] pr-8 pl-14 @max-[44rem]/pane:px-6">
    <FileText size={ICON_SIZE.lg} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" />
    <h2 title={row.name} className="min-w-0 truncate text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{row.name}</h2>
    {row.docSlug !== null ? <span title={`${row.docSlug}.md`} className="min-w-0 flex-1 truncate font-mono text-label text-[color:var(--color-text-tertiary)]">{row.docSlug}.md</span> : <span className="flex-1" />}
    <span className="flex flex-none items-center gap-5">
      {row.docSlug !== null ? <Link {...docsVaultAddress({ slug: row.docSlug, via: OPENED_FROM_REVIEW })} aria-label={reach('openDocumentLabel', { concept: row.name })} className={textPressClass()}>{reach('openDocument')}</Link> : null}
      {row.nodeId !== null ? <Link {...topologyFocusAddress(row.nodeId)} aria-label={reach('showOnMapLabel', { concept: row.name })} className={textPressClass()}>{reach('showOnMap')}</Link> : null}
    </span>
  </header>;
}
