import { useState } from 'react';
import { useTranslations } from 'use-intl';

import { resolveNodeDocument } from '@/entities/knowledge-graph';
import { OPENED_FROM_REVIEW } from '@/entities/docs-vault';
import type { RecheckReadingOfAgent, RecheckUndoOutcome, RoundsRunnerValue } from '@/features/library-rounds';
import { useOntologyInsight } from '@/features/vault-ontology';
import { useGitHoldSentence } from '@/shared/lib/git/use-git-hold-sentence';
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';
import { Button } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';
import { ASKED_COLUMN, AskedCard, AskedDocument, AskedHead, useAskedDocument } from '@/widgets/docs-vault';
import { cn } from '@/shared/lib/cn';
import { ANSWER_NOTE } from '../answer-note';
import { useConceptName } from './use-concept-name';

/** One the agent found no fault with: its reason over the document, and one press that makes it a question again. */
export function ConfirmedPane({ reading, scrollKey, onUndo, onUndone, onNext, onRead }: {
  reading: RecheckReadingOfAgent;
  scrollKey: string;
  onUndo: RoundsRunnerValue['undoRecheck'];
  /** With the key its question has in the list. */
  onUndone: (key: string) => void;
  /** `null` where it is the only one. */
  onNext: (() => void) | null;
  onRead: (slug: string) => void;
}) {
  const t = useTranslations('changeBriefing.review.confirmed');
  const { slug, path, reason, files } = reading.concept;
  const doc = useAskedDocument(slug);
  const { insight } = useOntologyInsight();
  const nodeId = insight?.nodes.find((node) => resolveNodeDocument(node).ownSlug === slug)?.id ?? null;
  const scroller = useKeptScroll(scrollKey);
  const [isUndoing, setUndoing] = useState(false);
  const [stopped, setStopped] = useState<RecheckUndoOutcome | 'busy' | null>(null);
  const undo = async () => {
    setUndoing(true);
    setStopped(null);
    const outcome = await onUndo(reading.runId, [path]);
    setUndoing(false);
    if (outcome?.outcome === 'undone') onUndone(nodeId ?? `doc:${slug}`);
    else setStopped(outcome ?? 'busy');
  };
  const card = <AskedCard testId="review-confirmed-reason" kicker={t('kicker')} asked={reason ?? t('noReason')} why={files.length > 0 ? t('read', { count: files.length, file: files[0]!.split('/').at(-1)! }) : undefined}>
    <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2">
      <Button variant="outline" size="md" data-testid="review-confirmed-undo" busy={isUndoing} busyLabel={t('undoing')} onClick={() => void undo()}>{t('undo')}</Button>
      {onNext ? <button type="button" data-testid="review-confirmed-next" onClick={onNext} className={controlClass({ shape: 'link', size: 'lg', tone: 'secondary', hoverInk: 'strong' })}>{t('next')}</button> : null}
    </div>
    {stopped ? <NotUndone stopped={stopped} /> : <p className={ANSWER_NOTE}>{t('undoNote')}</p>}
  </AskedCard>;
  return <article data-testid="review-confirmed-pane" className="@container/pane flex h-full min-w-0 flex-col">
    <AskedHead via={OPENED_FROM_REVIEW} name={useConceptName()(slug)} docSlug={slug} nodeId={nodeId} />
    <div ref={scroller} className="atlas-scroll-quiet min-h-0 flex-1 overflow-y-auto">
      {doc ? <AskedDocument via={OPENED_FROM_REVIEW} className="mx-auto @max-[44rem]/pane:-ml-4" doc={doc} onRead={onRead} inset={{ place: 'title', block: card }} />
        : <div className={cn(ASKED_COLUMN, 'mx-auto px-[var(--measure-doc-gutter)] py-8')}>{card}</div>}
    </div>
  </article>;
}

function NotUndone({ stopped }: { stopped: RecheckUndoOutcome | 'busy' }) {
  const t = useTranslations('changeBriefing.review.confirmed.notUndone');
  const recheck = useTranslations('changeBriefing.recheck');
  const holdWords = useGitHoldSentence();
  const says = stopped === 'busy' ? t('busy')
    : stopped.outcome === 'held' ? (stopped.hold?.reason === 'branch' ? recheck('undoHeldBranch', { branch: stopped.hold.detail }) : recheck('undoHeldGit', { reason: holdWords(stopped.hold) }))
    : stopped.outcome === 'refused' ? recheck('undoRefused', { detail: stopped.detail ?? '' })
    : t(stopped.outcome === 'gone' ? 'gone' : 'changed');
  return <p role="alert" className="mt-1.5 text-label text-[color:var(--color-status-warning)] [word-break:keep-all]">{says}</p>;
}
