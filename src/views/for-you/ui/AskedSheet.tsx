import { useMemo, useRef, type ReactNode } from 'react';
import { useNavigate } from '@tanstack/react-router';

import { OPENED_FROM_NEEDS_YOU, docsVaultAddress } from '@/entities/docs-vault';
import { resolveNodeDocument } from '@/entities/knowledge-graph';
import { useOntologyInsight } from '@/features/vault-ontology';
import { cn } from '@/shared/lib/cn';
import { ASKED_COLUMN, AskedDocument, AskedHead, BesideDocument, useAskedDocument, useBesideNotes, type DocumentAnswerMarks } from '@/widgets/docs-vault';
import { NearMap, nearConcepts, useRoomForMap } from '@/widgets/ontology-map';

import { PaneScroll } from './stage-parts';

/** Fewer documents than this leave the column beside a text all but empty: the map round the concept stands there instead. */
const FEWEST_BESIDE = 2;

/** One column until a line of prose at its full length has a second one beside it. */
const BODY = 'flex min-h-full flex-col @min-[60rem]/pane:flex-row @min-[60rem]/pane:justify-center @min-[60rem]/pane:gap-[clamp(1.5rem,calc(5.8cqw-2.5rem),4.5rem)]';

/**
 * What a document asks, inside the document: its name over the sheet, the text whole with the card in
 * it, and beside it what the question is about. `below` follows the text.
 */
export function AskedSheet({ slug, name, asks, answers = null, card, below, onPainted, scrollKey, isAnswered = false, testId = 'for-you-sheet' }: {
  slug: string;
  name: string;
  /** The words whose concepts stand beside the text. */
  asks: string;
  answers?: DocumentAnswerMarks | null;
  /** Stands under the document's first paragraph, or alone where there is no document to read. */
  card?: ReactNode;
  below?: ReactNode;
  onPainted?: () => void;
  scrollKey?: string | null;
  /** `asks` is an answer already given. */
  isAnswered?: boolean;
  testId?: string;
}) {
  const pane = useRef<HTMLElement>(null);
  const navigate = useNavigate();
  const doc = useAskedDocument(slug);
  const path = typeof doc?.frontmatter.path === 'string' && doc.frontmatter.path !== '' ? doc.frontmatter.path : null;
  const { insight } = useOntologyInsight();
  const nodeId = useMemo(() => insight?.nodes.find((node) => resolveNodeDocument(node).ownSlug === slug)?.id ?? null, [insight, slug]);
  const { notes, isRead } = useBesideNotes(slug, asks);
  const isThin = isRead && notes.length < FEWEST_BESIDE;
  const near = useMemo(() => (isThin && insight && nodeId !== null ? nearConcepts(insight, nodeId) : null), [insight, isThin, nodeId]);
  const hasRoom = useRoomForMap(pane);
  const isMapped = near !== null && hasRoom;
  const read = (id: string) => {
    const { ownSlug } = resolveNodeDocument(near?.nodes.find((node) => node.id === id));
    if (ownSlug !== null && ownSlug !== slug) void navigate(docsVaultAddress({ slug: ownSlug, via: OPENED_FROM_NEEDS_YOU }));
  };
  const hasFacts = doc !== null && (!isRead || notes.length > 0 || path !== null);
  // A code path alone is no column: it follows the text, which stands in the middle.
  const isAlone = isRead && notes.length === 0;
  return (
    <article ref={pane} data-testid={testId} className="@container/pane flex min-h-0 min-w-0 flex-1 flex-col">
      <AskedHead name={name} docSlug={slug} nodeId={nodeId} via={OPENED_FROM_NEEDS_YOU} />
      <PaneScroll focusable scrollKey={scrollKey} className="flex-1 [container-type:size]">
        <div className={isMapped ? 'flex min-h-full' : isAlone ? 'flex flex-col items-center' : BODY}>
          <div className={cn('min-w-0 max-w-[var(--measure-doc-column)]', isMapped ? 'ml-4 w-full' : 'w-full @max-[60rem]/pane:mx-auto')}>
            {doc ? <AskedDocument doc={doc} via={OPENED_FROM_NEEDS_YOU} answers={answers} onBodyPainted={onPainted} inset={card ? { place: 'lead', block: card } : undefined} /> : <div className={cn(ASKED_COLUMN, 'px-[var(--measure-doc-gutter)] py-4')}>{card}</div>}
            {below}
          </div>
          {isMapped ? <NearMap near={near} asked={nodeId!} read={nodeId!} onRead={read} /> : hasFacts ? (
            <div className={cn('w-full max-w-[var(--measure-doc-column)] px-[var(--measure-doc-gutter)] pb-12 @max-[60rem]/pane:mx-auto', !isAlone && '@min-[60rem]/pane:max-w-93 @min-[60rem]/pane:px-0 @min-[60rem]/pane:pt-11')}>
              <BesideDocument notes={notes} path={path} via={OPENED_FROM_NEEDS_YOU} isAnswered={isAnswered} />
            </div>
          ) : null}
        </div>
      </PaneScroll>
    </article>
  );
}
