import { useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import { commandShownOf, permissionScope, permissionShapeOf, proposedEditOf, spelledOut, titleIsCommand, undrawnArgumentsOf } from '@/features/acp-session';
import {
  fieldNameKey,
  ontologyChangeHeadline,
  OntologyChangeReview,
} from '@/features/ontology-change-review';
import { buildOntologyChangeSet, useRelationVocabulary, type OntologyChangeSet } from '@/entities/knowledge-graph';

import { cn } from '@/shared/lib/cn';
import { PlanText } from '@/shared/ui/chat-markdown/plan-text';
import { useAskBeforeEveryWrite } from '@/shared/lib/preferences/agent-write-preferences';
import type { PendingPermission } from '@/features/acp-session';
import type { TaskMeaningReviewController } from '../model/use-task-meaning-review';
import type { WriteCheck } from './chat-panel/chat-panel-props';
import { PermissionChange } from './chat-panel/permission/PermissionChange';
import { PermissionArguments, PermissionCommand } from './chat-panel/permission/PermissionCommand';
import { PermissionDecisions } from './chat-panel/permission/PermissionDecisions';
import { PermissionHeader } from './chat-panel/permission/PermissionHeader';
import { PermissionWriteVerdict } from './chat-panel/permission/PermissionWriteVerdict';
import { isAllowOnceDisabled, meaningAuthority } from './chat-panel/permission/allow-once-gate';
import {
  allowEffect as allowEffectOf,
  answeredKey,
  permissionBodyKey,
  permissionTitleKey,
} from './chat-panel/permission/permission-wording';
import { summarizeProposal } from './chat-panel/permission/task-review/meaning-units';
import { TaskReview } from './chat-panel/permission/task-review/TaskReview';
import { useTaskReviewState } from './chat-panel/permission/task-review/use-task-review-state';
import { usePermissionAnswer } from './chat-panel/permission/use-permission-answer';
import { useScrollEdgeFade } from './chat-panel/permission/use-scroll-edge-fade';

export function AcpPermissionCard({
  pending,
  changeSet: providedChangeSet,
  activeItemIndex,
  onActiveItemChange,
  vaultPath,
  writeCheck = null,
  taskReview,
  onRequestCorrection,
  onDefer,
}: {
  pending: PendingPermission;
  /** The check of the wiki page this write would leave; null where no check will come. */
  writeCheck?: WriteCheck | null;
  taskReview?: TaskMeaningReviewController;
  onRequestCorrection?: () => void;
  onDefer?: () => void;
  vaultPath?: string | null;
  changeSet?: OntologyChangeSet | null;
  activeItemIndex?: number;
  onActiveItemChange?: (index: number) => void;
}) {
  const t = useTranslations('acpChat.permission');
  const tChange = useTranslations('ontologyChangeReview');
  const relationName = useRelationVocabulary();
  const asksEveryWrite = useAskBeforeEveryWrite();
  const tTalk = useTranslations('acpChat.talk');
  const { request, resolve } = pending;
  const plan = request.onlyPerson === 'plan' && typeof request.rawInput.plan === 'string' ? request.rawInput.plan : null;
  const { lostAnswers = 0 } = pending;
  const reviewStateKey = `${lostAnswers}:${typeof request.requestId}:${String(request.requestId)}:${request.toolCallId ?? ''}`;
  const review = useTaskReviewState(reviewStateKey);
  const answer = usePermissionAnswer(reviewStateKey, lostAnswers > 0);
  const { answered, failed, settled } = answer;
  const legendId = useId();
  const taskOrigin = pending.origin?.turn && pending.origin.task
    ? { ...pending.origin.turn, ...pending.origin.task, sessionGeneration: pending.origin.sessionGeneration }
    : null;
  const ontologyWrite = request.reviewKind === 'ontology-write' && Boolean(request.toolName);
  const changeSet = providedChangeSet === undefined
    ? ontologyWrite
      ? buildOntologyChangeSet(request.toolName!, request.rawInput)
      : null
    : providedChangeSet;
  const taskBound = Boolean(changeSet && taskOrigin);
  const headline = changeSet ? ontologyChangeHeadline(changeSet) : null;
  const headlineFieldKey = headline?.fieldKey ? fieldNameKey(headline.fieldKey) : null;
  const targetName = typeof headline?.values.name === 'string' ? headline.values.name : null;
  /* `statedOnly`: the agent's own list of files, shown beside what it calls the request, since a move can write a path the list leaves out. */
  const { intent, serverConsent, targetPaths, statedOnly, locality: placeOfRequest, command, unstatedFiles, toolAlone } = permissionShapeOf(request, vaultPath ?? null);
  // A plan touches nothing, so it is no request to reach outside the folder.
  const locality = plan === null ? placeOfRequest : 'inside-folder';
  const askedSentence = serverConsent ? request.title : null;
  const commandShown = ontologyWrite ? null : commandShownOf(request);
  const edit = ontologyWrite ? null : proposedEditOf(request);
  const isEditDrawn = intent === 'edit' && !unstatedFiles && edit !== null && edit.changes.length > 0 && !edit.saysMore;
  const sent = ontologyWrite || plan !== null || commandShown ? [] : undrawnArgumentsOf(request, isEditDrawn);
  const titleSaysMore = request.title !== null && !(commandShown && titleIsCommand(request.title, request));
  const shownTitle = commandShown && request.title !== null ? spelledOut(request.title) : request.title;
  const scope = permissionScope(request.options);

  const allowOnce = request.options.find((o) => o.kind === 'allow_once');
  const rejectOnce = request.options.find((o) => o.kind === 'reject_once');
  // A lasting allow would answer the next write too, which is to ask.
  const allowAlways = asksEveryWrite ? undefined : request.options.find((o) => o.kind === 'allow_always');
  const activeReviewItem = changeSet?.items[activeItemIndex ?? 0] ?? changeSet?.items[0] ?? null;
  const summary = summarizeProposal(activeReviewItem, { relation: relationName, relationNotes: tChange('fieldName.relation_notes') });
  const coverageLine = summary.coverage === 'incomplete'
    ? t('taskReview.incomplete', {
        inspected: summary.visibleMeaningUnits.length,
        total: summary.meaningUnitCount,
        omitted: summary.omittedMeaningUnits,
      })
    : t(`taskReview.${summary.coverage}`);

  const titleRef = useRef<HTMLParagraphElement | null>(null);
  const { scrollRef, contentRef, edge, measure, mask } = useScrollEdgeFade();
  const { scrollRef: questionRef, contentRef: headerRef, edge: questionEdge, measure: measureQuestion, mask: questionMask } = useScrollEdgeFade();
  /* A card may come in the middle of a sentence: the focus then stays there, and it never goes to an answer, or the next space would press it. */
  const [cameWhileWriting] = useState(() => {
    const field = document.activeElement;
    return (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) && field.value !== '';
  });
  useEffect(() => {
    if (!cameWhileWriting) titleRef.current?.focus({ preventScroll: true });
  }, [cameWhileWriting]);

  const pageChecking = writeCheck?.state === 'checking';
  const allowDisabled = isAllowOnceDisabled({
    hasAllowOnceOption: Boolean(allowOnce),
    acceptingMeaning: review.acceptingMeaning,
    reviewStatus: taskReview?.status,
    executionBlocked: taskReview?.executionBlocked,
    pageChecking,
  });
  const answeredMessageKey = answeredKey({ answered, failed, targetName, ontologyWrite });
  const answeredText = answeredMessageKey === null ? '' : t(answeredMessageKey, { name: targetName ?? '' });

  const titleText = plan !== null ? tTalk('plan.title') : headline
    ? tChange(`headline.${headline.key}`, {
        ...headline.values,
        ...(headline.fieldKey
          ? { field: headlineFieldKey ? tChange(headlineFieldKey) : headline.fieldKey }
          : {}),
      })
    : t(permissionTitleKey({ ontologyWrite, serverConsent, locality, intent, statedOnly, command, unstatedFiles, toolAlone }));
  const bodyText = plan !== null ? tTalk('plan.body') : t(
    permissionBodyKey({
      ontologyWrite,
      executionBlocked: taskReview?.executionBlocked,
      reviewReady: taskReview?.status === 'ready',
      serverConsent,
      locality,
      command,
      unstatedFiles,
      toolAlone,
    }),
  );
  const allowEffect = allowEffectOf(changeSet, targetName);
  const allowEffectText = allowEffect.kind === 'batch'
    ? t('taskReview.allowEffectBatch', { count: allowEffect.count })
    : allowEffect.kind === 'named'
      ? t('taskReview.allowEffectNamed', { name: allowEffect.name })
      : t('taskReview.allowEffect');

  return (
    <>
      <section
        role="alertdialog"
        aria-labelledby="acp-permission-title"
        aria-describedby="acp-permission-body"
        data-testid="acp-permission-card"
        data-answered={settled ? answered : undefined}
        inert={settled ? true : undefined}
        className={cn(
          'ai-row-swap flex max-h-full min-h-0 flex-col gap-3 rounded-panel border p-[var(--card-pad)]',
          ontologyWrite
            ? 'border-[color:var(--color-indigo-a28)] bg-[color:var(--color-indigo-a08)]'
            : locality !== 'elsewhere'
              ? 'border-[color:var(--color-border-soft)] bg-[color:var(--color-elevated)] shadow-[var(--shadow-elevation-2)]'
              : 'border-[color:var(--color-amber-source-a35)] bg-[color:var(--color-elevated)] bg-[image:linear-gradient(var(--color-amber-source-a08),var(--color-amber-source-a08))] shadow-[var(--shadow-elevation-2)]',
        )}
      >
        {/* Scrolls only where the header leaves the question no room; the answers stay under it either way. */}
        <div
          ref={questionRef}
          data-testid="acp-permission-question"
          onScroll={measureQuestion}
          style={questionMask ? { maskImage: questionMask, WebkitMaskImage: questionMask } : undefined}
          className="atlas-scroll-quiet -m-1 flex min-h-0 shrink flex-col gap-3 overflow-y-auto p-1"
        >
          <div ref={headerRef} className="shrink-0">
            <PermissionHeader
              titleRef={titleRef}
              titleText={titleText}
              bodyText={bodyText}
              taskBound={taskBound}
              ontologyWrite={ontologyWrite}
              locality={locality}
              changeSet={changeSet}
              activeReviewItem={activeReviewItem}
              activeItemIndex={activeItemIndex}
              depth={review.depth}
              onDepthChange={review.setDepth}
              executionBlocked={taskReview?.executionBlocked}
            />
          </div>

          <div
            ref={scrollRef}
            data-testid="acp-permission-body-scroll"
            data-edge={edge.top || edge.bottom ? `${edge.top ? 'top' : ''}${edge.top && edge.bottom ? '-' : ''}${edge.bottom ? 'bottom' : ''}` : undefined}
            onScroll={measure}
            style={mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined}
            className={cn(
              'atlas-scroll-quiet flex shrink flex-col overflow-y-auto [@media(max-width:480px)]:flex-none [@media(max-width:480px)]:overflow-visible [@media(max-height:520px)]:flex-none [@media(max-height:520px)]:overflow-visible',
              taskBound ? 'min-h-24' : 'min-h-0',
            )}
          >
            <div ref={contentRef} className="flex flex-col gap-3">
            {taskBound && changeSet && taskOrigin ? (
              <TaskReview
                changeSet={changeSet}
                taskOrigin={taskOrigin}
                taskReview={taskReview}
                request={request}
                vaultPath={vaultPath}
                review={review}
                summary={summary}
                coverageLine={coverageLine}
                activeItemIndex={activeItemIndex}
                onActiveItemChange={onActiveItemChange}
                legendId={legendId}
                canCorrect={Boolean(onRequestCorrection)}
                canDefer={Boolean(onDefer)}
                allowEffect={allowEffectText}
              />
            ) : plan !== null ? (
              <PlanText plan={spelledOut(plan)} source={<p className="whitespace-pre-wrap wrap-anywhere text-body leading-prose text-[color:var(--color-text-primary)]">{spelledOut(plan)}</p>} />
            ) : changeSet ? (
              <OntologyChangeReview changeSet={changeSet} activeItemIndex={activeItemIndex} onActiveItemChange={onActiveItemChange} />
            ) : askedSentence ? (
              <p
                data-testid="acp-permission-ask"
                className="wrap-anywhere text-body leading-prose text-[color:var(--color-text-primary)]"
              >
                {askedSentence}
              </p>
            ) : (
              <div className="grid gap-1 rounded-chip bg-[color:var(--color-overlay-1)] px-3 py-2.5">
                <p
                  data-testid="acp-permission-intent"
                  data-intent={intent}
                  className="text-label leading-label text-[color:var(--color-text-primary)]"
                >
                  {t(`intent.${intent}`)}
                </p>
                {!ontologyWrite && statedOnly && request.title ? (
                  <p data-testid="acp-permission-stated-title" className={cn('wrap-anywhere text-body leading-body text-[color:var(--color-text-secondary)]', commandShown && 'line-clamp-2')}>
                    {shownTitle}
                  </p>
                ) : null}
                {ontologyWrite ? null : targetPaths.length > 0 ? (
                  targetPaths.map((path) => (
                    <p
                      key={path}
                      data-testid="acp-permission-path"
                      className="break-all font-mono text-label leading-label text-[color:var(--color-text-primary)]"
                    >
                      {path}
                    </p>
                  ))
                ) : titleSaysMore || !commandShown ? (
                  <p
                    data-testid="acp-permission-request-title"
                    className={cn('wrap-anywhere text-body leading-body text-[color:var(--color-text-secondary)]', commandShown && 'line-clamp-2')}
                  >
                    {shownTitle ?? t('unknownTarget')}
                  </p>
                ) : null}
                {commandShown ? <PermissionCommand command={commandShown} request={request} /> : null}
                {ontologyWrite || targetPaths.length > 0 ? null : request.alsoNamedPaths?.map((path) => (
                  <p
                    key={path}
                    data-testid="acp-permission-path"
                    className="break-all font-mono text-label leading-label text-[color:var(--color-text-primary)]"
                  >
                    {spelledOut(path)}
                  </p>
                ))}
                <PermissionArguments shown={sent} />
                {intent === 'edit' && edit && !unstatedFiles ? <PermissionChange edit={edit} namedAbove={targetPaths.length === 1 ? targetPaths[0]! : null} /> : null}
              </div>
            )}

            {askedSentence && !changeSet && sent.length > 0 ? (
              <div className="grid gap-1 rounded-chip bg-[color:var(--color-overlay-1)] px-3 py-2.5"><PermissionArguments shown={sent} /></div>
            ) : null}

            {(changeSet || askedSentence) && !ontologyWrite && request.filePath ? (
              <p
                data-testid="acp-permission-path"
                className="break-all rounded-chip bg-[color:var(--color-overlay-1)] px-3 py-2.5 font-mono text-label leading-label text-[color:var(--color-text-primary)]"
              >
                {request.filePath}
              </p>
            ) : null}

            {pending.removals ? (
              <div data-testid="acp-permission-removals" className="grid gap-1 rounded-chip bg-[color:var(--color-overlay-1)] px-3 py-2.5">
                <p className="text-label leading-label text-[color:var(--color-text-primary)]">
                  {t('removals.title', { count: pending.removals.slugs.length })}
                </p>
                <p className="text-label leading-label text-[color:var(--color-text-secondary)]">{t('removals.body')}</p>
                <ul className="grid list-none gap-0.5">
                  {pending.removals.slugs.map((slug) => (
                    <li key={slug} data-testid="acp-permission-removal" className="break-all font-mono text-label leading-label text-[color:var(--color-text-primary)]">
                      {slug}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {writeCheck ? <PermissionWriteVerdict check={writeCheck} /> : null}
            {pending.isOutsidePlace ? (
              <p data-testid="acp-permission-outside-place" className="text-label leading-label text-[color:var(--color-text-secondary)]">{tTalk('outsidePlace')}</p>
            ) : null}
            </div>
          </div>
        </div>

        {/* Keeps its line once everything is read, so scrolling to the end moves no answer. */}
        {(commandShown || sent.length > 0 || (edit && edit.changes.length > 0)) && (edge.top || edge.bottom || questionEdge.top || questionEdge.bottom) ? (
          <p
            data-testid="acp-permission-command-goes-on"
            className={cn('shrink-0 text-label leading-label text-[color:var(--color-status-warning)]', !edge.bottom && !questionEdge.bottom && 'invisible')}
          >
            {t(commandShown ? 'commandGoesOn' : isEditDrawn ? 'changeGoesOn' : sent.length > 0 ? 'requestGoesOn' : 'changeGoesOn')}
          </p>
        ) : null}

        <PermissionDecisions
          taskBound={taskBound}
          meaningAuthority={meaningAuthority(taskReview)}
          onRequestCorrection={onRequestCorrection}
          onDefer={onDefer}
          answer={answer}
          answeredText={answeredText}
          legendId={legendId}
          allowDisabled={allowDisabled}
          allowOnce={allowOnce}
          rejectOnce={rejectOnce}
          allowAlways={allowAlways}
          allowAlwaysDisabled={pageChecking}
          offer={pending.offer}
          allowRestOfTurn={pending.removals?.allowRest}
          ontologyWrite={ontologyWrite}
          words={plan === null ? undefined : { allow: tTalk('plan.go'), reject: tTalk('plan.keep') }}
          scope={scope}
          resolve={resolve}
        />
      </section>
      {cameWhileWriting && answeredText === '' ? <span role="alert" className="sr-only">{titleText}</span> : null}
      <span role="status" className="sr-only">
        {answeredText}
      </span>
    </>
  );
}
