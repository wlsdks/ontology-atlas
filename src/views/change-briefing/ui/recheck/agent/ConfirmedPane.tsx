import { useMemo, useState } from 'react';
import { useTranslations } from 'use-intl';

import { resolveNodeDocument } from '@/entities/knowledge-graph';
import { OPENED_FROM_REVIEW } from '@/entities/docs-vault';
import type { RecheckReadingOfAgent, RecheckUndoOutcome, RoundsRunnerValue } from '@/features/library-rounds';
import { useOntologyInsight } from '@/features/vault-ontology';
import { nameOfProgram } from '@/shared/lib/agent-chat/talk/talk-program';
import { cn } from '@/shared/lib/cn';
import { useGitHoldSentence } from '@/shared/lib/git/use-git-hold-sentence';
import { Button } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';
import { AskedHead } from '@/widgets/docs-vault';
import { recordedChanges } from '../../../model/recheck-changes';
import type { RecheckBoard } from '../../../model/use-recheck-board';
import { ANSWER_NOTE } from '../answer-note';
import { ChangedFiles } from '../ChangedFiles';
import { CodeSide } from '../CitedEvidence';
import { ANSWERS_FOOT } from '../code-question-layout';
import { DescriptionBesideCode } from '../DescriptionBesideCode';
import { useConceptName } from './use-concept-name';

/** One the agent found no fault with: its reason over the document and the change it was read against, and one press that makes it a question again. */
export function ConfirmedPane({ reading, aside, scrollKey, onUndo, onUndone, onNext, onRead }: {
  reading: RecheckReadingOfAgent;
  aside: RecheckBoard['aside'];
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
  const { insight } = useOntologyInsight();
  const nodeId = insight?.nodes.find((node) => resolveNodeDocument(node).ownSlug === slug)?.id ?? null;
  const changes = useMemo(() => recordedChanges(reading.concept), [reading.concept]);
  const [isUndoing, setUndoing] = useState(false);
  const [stopped, setStopped] = useState<RecheckUndoOutcome | 'busy' | null>(null);
  // With the default branch out, a check that is not on the branch beside it came in by a merge.
  const isMerged = aside !== null && !aside.answered.includes(path);
  const undo = async () => {
    setUndoing(true);
    setStopped(null);
    const outcome = await onUndo(reading.runId, [path]);
    setUndoing(false);
    if (outcome?.outcome === 'undone') onUndone(nodeId ?? `doc:${slug}`);
    else setStopped(outcome ?? 'busy');
  };
  const foot = <div className={cn(ANSWERS_FOOT, 'flex-row items-start justify-between gap-x-6')}>
    <div className="min-w-0">
      {isMerged ? null : <Button variant="outline" size="md" data-testid="review-confirmed-undo" busy={isUndoing} busyLabel={t('undoing')} onClick={() => void undo()}>{t('undo')}</Button>}
      {stopped ? <NotUndone stopped={stopped} /> : <p data-testid="review-confirmed-note" className={cn(ANSWER_NOTE, isMerged && 'mt-0')}>{t(isMerged ? 'merged' : 'undoNote')}</p>}
    </div>
    {onNext ? <button type="button" data-testid="review-confirmed-next" onClick={onNext} className={controlClass({ shape: 'link', size: 'lg', tone: 'secondary', hoverInk: 'strong', className: 'h-10 flex-none' })}>{t('next')}</button> : null}
  </div>;
  return <article data-testid="review-confirmed-pane" className="@container/pane flex h-full min-w-0 flex-col">
    <AskedHead via={OPENED_FROM_REVIEW} name={useConceptName()(slug)} docSlug={slug} nodeId={nodeId} className="px-8 @max-[60rem]/pane:px-6" />
    <DescriptionBesideCode
      testId="review-confirmed-reason"
      scrollKey={scrollKey}
      docSlug={slug}
      heading={reason ?? t('noReason')}
      line={<span>{t('read', { agent: nameOfProgram('claude-code'), count: files.length, file: files[0]?.split('/').at(-1) ?? '' })}</span>}
      says={null}
      marks={null}
      isMarked={false}
      isBusy={false}
      onRead={onRead}
      code={<CodeSide scrollKey={`${scrollKey}:code`}><ChangedFiles changes={changes} /></CodeSide>}
      foot={foot}
    />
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
