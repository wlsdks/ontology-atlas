import type { Ref } from 'react';
import { Eye, GitCompareArrows } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { permissionLocality } from '@/features/agent-talk';
import { useRelationVocabulary, type OntologyChangeSet } from '@/entities/knowledge-graph';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { ReviewItem } from './task-review/meaning-units';
import type { ReviewDepth } from './task-review/use-task-review-state';

/**
 * What the request is, in one line, and for a task-bound change which change of the batch is open
 * and how deep to look. Focus lands on the title (`titleRef`).
 */
export function PermissionHeader({
  titleRef,
  titleText,
  bodyText,
  isBodyQuiet,
  locality,
  taskBound,
  ontologyWrite,
  changeSet,
  activeReviewItem,
  activeItemIndex,
  depth,
  onDepthChange,
  executionBlocked,
}: {
  titleRef: Ref<HTMLParagraphElement>;
  titleText: string;
  bodyText: string;
  /** Read out and not shown. */
  isBodyQuiet: boolean;
  /** The warning dot stands only where the request can reach outside the project. */
  locality: ReturnType<typeof permissionLocality>;
  taskBound: boolean;
  ontologyWrite: boolean;
  changeSet: OntologyChangeSet | null;
  activeReviewItem: ReviewItem | null;
  activeItemIndex?: number;
  depth: ReviewDepth;
  onDepthChange: (depth: ReviewDepth) => void;
  executionBlocked: boolean | undefined;
}) {
  const t = useTranslations('agentTalk.permission');
  const tChange = useTranslations('ontologyChangeReview');
  const relationName = useRelationVocabulary();
  const titleIcon = ontologyWrite ? (
    <GitCompareArrows size={ICON_SIZE.md} aria-hidden className="text-[color:var(--color-indigo-accent)]" />
  ) : taskBound ? (
    <Eye size={ICON_SIZE.md} aria-hidden className="text-[color:var(--color-text-tertiary)]" />
  ) : locality !== 'elsewhere' ? null : (
    <span aria-hidden data-testid="talk-permission-outside" className="size-2 rounded-full bg-[color:var(--color-status-warning)]" />
  );
  return (
    <header className="grid shrink-0 gap-2">
      <p
        id="talk-permission-title"
        ref={titleRef}
        tabIndex={-1}
        data-waits-for-person=""
        className="wrap-anywhere text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] focus-visible:outline-none"
      >
        {titleIcon ? <span className="mr-2 inline-flex h-[1lh] items-center align-top">{titleIcon}</span> : null}
        {titleText}
      </p>
      {taskBound && changeSet ? (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <p
            data-testid="task-review-scope"
            className="min-w-0 wrap-anywhere text-label leading-label text-[color:var(--color-text-secondary)]"
          >
            <span className="font-mono">
              {activeReviewItem?.relation
                ? t('taskReview.scopeRelation', {
                    from: activeReviewItem.relation.from,
                    type: relationName(activeReviewItem.relation.type),
                    to: activeReviewItem.relation.to,
                  })
                : activeReviewItem?.target ?? tChange('unknownTarget')}
            </span>
            {changeSet.itemCount > 1
              ? ` · ${t('taskReview.scopeItem', {
                  selected: (activeItemIndex ?? 0) + 1,
                  items: changeSet.itemCount,
                })}`
              : null}
          </p>
          <SegmentedControl
            ariaLabel={t('taskReview.depthLabel')}
            value={depth}
            onChange={onDepthChange}
            size="md"
            testId="task-review-depth"
            className="shrink-0"
            options={([
              ['summary', 'taskReview.summary'],
              ['compare', 'taskReview.compare'],
              ['details', 'taskReview.details'],
            ] as const).map(([value, key]) => ({ value, label: t(key), testId: `task-review-depth-${value}` }))}
          />
        </div>
      ) : null}
      <p
        id="talk-permission-body"
        className={isBodyQuiet || (taskBound && !executionBlocked)
          ? 'sr-only'
          : 'wrap-anywhere text-label leading-label text-[color:var(--color-text-secondary)]'}
      >
        {bodyText}
      </p>
    </header>
  );
}
