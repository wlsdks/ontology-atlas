import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { ChevronLeft } from 'lucide-react';
import { OPENED_FROM_REVIEW, type VaultDoc } from '@/entities/docs-vault';
import { useVaultSessionIdentityScope } from '@/entities/vault-session';
import { resolveNodeDocument } from '@/entities/knowledge-graph';
import { useOntologyInsight } from '@/features/vault-ontology';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { resolveLocaleDisplayName } from '@/shared/lib/locale-text/locale-display-name';
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';
import { useScreenEscape } from '@/shared/lib/overlays/escape-layers';
import { controlClass } from '@/shared/ui/control-class';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { AskedHead } from '@/widgets/docs-vault';
import { NearMap, nearConcepts, useRoomForMap } from '@/widgets/ontology-map';
import type { RecheckRow } from '../../model/recheck';
import { useCitedLines } from '../../model/use-cited-code';
import type { RecheckBoard } from '../../model/use-recheck-board';
import type { ReadBeside } from '../../model/use-read-beside';
import type { ReviewQueue } from '../../model/use-review-queue';
import { CodeQuestion } from './CodeQuestion';
import { DocumentQuestion } from './DocumentQuestion';

/** Whether the question is answered from the code beside its description; any other is answered from the document's own text. */
const isAboutCode = (row: RecheckRow) => row.reason === 'stale' || row.alsoMoved !== undefined;

/** The chosen concept, over the rest of the page: its document, or the code it was written from, with the question in it. */
export function QuestionPane({ queue, board, beside }: { queue: ReviewQueue; board: RecheckBoard; beside: ReadBeside }) {
  const { key, row } = queue.question!;
  const read = useCitedLines(row.docSlug === null ? null : row);
  // The questions a press away are read ahead: a description that grew after it came would push the answers down.
  const [after, before] = [queue.beside(1)?.row, queue.beside(-1)?.row];
  useCitedLines(after?.docSlug == null ? null : after);
  useCitedLines(before?.docSlug == null ? null : before);
  const isCode = isAboutCode(row) && !beside.doc;
  const scrollKey = `${useVaultSessionIdentityScope()}:review-question:${key}${beside.doc ? `:${beside.doc.slug}` : ''}`;
  const scroller = useKeptScroll(isCode ? null : scrollKey);
  const pane = useRef<HTMLElement>(null);
  const wasInPane = useRef(false);
  const intent = useFocusIntent();
  // An answer in a document's text, or a name pressed at its end, leaves with that text, and the focus would fall to the page's start.
  useEffect(() => {
    if (wasInPane.current && document.activeElement === document.body) intent.focus(() => pane.current?.querySelector<HTMLElement>('[data-read-back], [data-asked]'), { preventScroll: true });
  }, [intent, key, beside.doc]);
  useScreenEscape(beside.doc !== null, beside.leave);
  const { insight } = useOntologyInsight();
  const near = useMemo(() => (insight && row.nodeId !== null ? nearConcepts(insight, row.nodeId) : null), [insight, row.nodeId]);
  const hasRoom = useRoomForMap(pane);
  const nodeOf = (slug: string) => insight?.nodes.find((node) => resolveNodeDocument(node).ownSlug === slug)?.id ?? null;
  const readNode = beside.doc ? nodeOf(beside.doc.slug) : null;
  const readFromMap = (id: string) => {
    const { ownSlug } = resolveNodeDocument(near?.nodes.find((node) => node.id === id));
    if (ownSlug !== null) beside.open(ownSlug);
  };
  const map = !isCode && near !== null && hasRoom ? <NearMap key={key} near={near} asked={row.nodeId!} read={near.nodes.some(({ id }) => id === readNode) ? readNode! : row.nodeId!} onRead={readFromMap} /> : null;
  const shared = { queue, board, onRead: beside.open, ...read };
  return <article
    ref={pane}
    data-testid="review-question"
    data-reason={row.reason}
    data-heap={queue.heap?.name}
    onFocusCapture={() => { wasInPane.current = true; }}
    onBlurCapture={({ relatedTarget }) => { if (relatedTarget !== null) wasInPane.current = pane.current?.contains(relatedTarget) ?? false; }}
    className="@container/pane flex h-full min-w-0 flex-col"
  >
    {beside.doc ? <ReadHead doc={beside.doc} nodeId={readNode} asked={row.name} onBack={beside.leave} /> : <AskedHead via={OPENED_FROM_REVIEW} name={row.name} docSlug={row.docSlug} nodeId={row.nodeId} className={isCode ? 'px-8 @max-[60rem]/pane:px-6' : undefined} />}
    {isCode ? <CodeQuestion {...shared} scrollKey={scrollKey} /> : <div ref={scroller} data-testid="review-pane-scroll" data-pane-scroll className="atlas-scroll-quiet min-h-0 flex-1 overflow-y-auto [container-type:size]">
      <DocumentQuestion key={key} {...shared} map={map} readDoc={beside.doc} />
    </div>}
  </article>;
}

/** The document read in place of the asked one, after the way back to that one. */
function ReadHead({ doc, nodeId, asked, onBack }: { doc: VaultDoc; nodeId: string | null; asked: string; onBack: () => void }): ReactNode {
  const t = useTranslations('askedDocument');
  const locale = useLocale();
  return <AskedHead via={OPENED_FROM_REVIEW} name={resolveLocaleDisplayName(doc.frontmatter, locale, doc.title)} docSlug={doc.slug} nodeId={nodeId}
    lead={<button type="button" data-read-back data-testid="review-read-back" aria-label={t('backToAsked', { concept: asked })} onClick={onBack} className={controlClass({ shape: 'link', size: 'lg', tone: 'secondary', hoverInk: 'strong', className: 'mr-4 max-w-[40%] min-w-0 flex-none gap-2' })}>
      <ChevronLeft size={ICON_SIZE.md} aria-hidden className="flex-none" /><span className="truncate">{asked}</span>
    </button>} />;
}
