import { useRef, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { displayFolderPath } from '@/shared/lib/vault-folder/display-folder-path';
import { Button } from '@/shared/ui';
import { TaskAnswer, useTaskAnswer } from '@/widgets/work-monitor';

import { autoPullAsk, type ForYouAutoPullRow, type ForYouCutOffRow, type ForYouRow, type ForYouSessionRow } from '../model/for-you-row';
import { CutOffStage } from './CutOffStage';
import { AskStage, type RequestAnswers } from './AskStage';
import { useRowTitle } from './ForYouQueue';
import { KeptStage } from './question/KeptStage';
import { QuestionStage, type QuestionStageProps } from './question/QuestionStage';
import { ACT_LINK, FactRows, StageAct, StageCard, StageHead, StageItem, StopClock, type Fact } from './stage-parts';

export interface StageProps {
  row: ForYouRow;
  nowMs: number;
  onOpen: (row: ForYouRow) => void;
  onDismiss: (row: ForYouCutOffRow) => void;
  requests: RequestAnswers;
  question: Omit<QuestionStageProps, 'row' | 'leaving'>;
  /** Gives the keyboard back to the open item's row. */
  onLeaveCard: () => void;
  /** The item just left, still fading: it takes no part in reading or testing the page. */
  leaving?: boolean;
}

/**
 * The open item, in one form and one column for every kind: who asks, the ask, the answers and what
 * each does, then what stands behind it. The section is the size its top inset is measured against.
 */
export function ForYouStage({ row, leaving = false, ...props }: StageProps) {
  const title = useRowTitle()(row);
  return (
    <section data-testid={leaving ? 'for-you-detail-leaving' : 'for-you-detail'} data-row-kind={row.kind} aria-label={title} className="flex h-full min-h-0 min-w-0 flex-col [container-type:size]">
      <RowStage row={row} leaving={leaving} {...props} />
    </section>
  );
}

function RowStage({ row, nowMs, onOpen, onDismiss, requests, question, leaving, onLeaveCard }: StageProps) {
  switch (row.kind) {
    case 'question':
      return <QuestionStage row={row} leaving={leaving} {...question} />;
    case 'kept':
      return <KeptStage row={row} leaving={leaving ?? false} answers={question.answers.kept} onLeaveField={question.onLeaveField} onOpen={() => onOpen(row)} onNext={question.onNext} />;
    case 'ask':
      return <AskStage row={row} onOpen={onOpen} requests={requests} />;
    case 'cutOff':
      return <CutOffStage row={row} nowMs={nowMs} onOpen={onOpen} onDismiss={onDismiss} />;
    case 'autoPull':
      return <AutoPullStage row={row} onOpen={onOpen} />;
    case 'session':
      return row.task === null ? <SessionStage row={row} onOpen={onOpen} /> : <TaskStage row={row} task={row.task.id} onOpen={onOpen} onLeaveCard={onLeaveCard} />;
  }
}

function OpenButton({ row, onOpen, children }: { row: ForYouRow; onOpen: (row: ForYouRow) => void; children: ReactNode }) {
  return (
    <Button variant="primary" size="md" className="flex-none" data-testid="for-you-action" onClick={() => onOpen(row)}>
      {children}
    </Button>
  );
}

/** Auto-pull stopped until the person signs in or looks at why; Git holds both. */
function AutoPullStage({ row, onOpen }: { row: ForYouAutoPullRow; onOpen: (row: ForYouRow) => void }) {
  const t = useTranslations('forYou');
  const { branch, folders, state, waitsSinceAt } = row.need;
  const asks = autoPullAsk(row.need);
  const since = state.kind === 'sign-in' ? state.sinceAt : waitsSinceAt;
  const facts: Fact[] = [
    { id: 'branch', label: t('fact.branch'), value: branch, mono: true },
    { id: 'folder', label: t('fact.folder'), value: folders.map((folder) => displayFolderPath(folder)).join(', '), title: folders.join('\n'), mono: true },
  ];
  return (
    <StageCard
      head={<StageHead kind="autoPull" name="Atlas">{since === null ? null : <StopClock since={Date.parse(since)} />}</StageHead>}
      ask={t(`autoPull.${asks}`, { branch })}
      foot={<StageAct action={<OpenButton row={row} onOpen={onOpen}>{t('action.git')}</OpenButton>}>{t(`autoPull.${asks}Does`)}</StageAct>}
    >
      <FactRows facts={facts} />
    </StageCard>
  );
}

/** Where a waiting agent works. */
function usePlaceFacts(row: ForYouSessionRow): Fact[] {
  const t = useTranslations('forYou');
  return [
    ...(row.project ? [{ id: 'project', label: t('fact.project'), value: row.project }] : []),
    ...(row.branch && row.branch !== row.worktree ? [{ id: 'branch', label: t('fact.branch'), value: row.branch, mono: true }] : []),
    ...(row.path ? [{ id: 'folder', label: t('fact.folder'), value: displayFolderPath(row.path), title: row.path, mono: true }] : []),
  ];
}

/** The agent of a task asks: the very card that Work shows, answered here. Where Atlas heard no question, the way to Work. */
function TaskStage({ row, task, onOpen, onLeaveCard }: { row: ForYouSessionRow; task: string; onOpen: (row: ForYouRow) => void; onLeaveCard: () => void }) {
  const t = useTranslations('forYou');
  const facts = usePlaceFacts(row);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const view = useTaskAnswer({ task, goesOn: false, readAtMs: 0, isFileOpen: false });
  if (view.asks.length === 0 && view.shows === null) return <SessionStage row={row} onOpen={onOpen} />;
  return (
    <StageItem testId="for-you-card" behind={<FactRows facts={facts} />}>
      <StageHead kind="session" name="Claude Code" detail={row.task?.name}>
        <button type="button" data-testid="for-you-action" onClick={() => onOpen(row)} className={ACT_LINK}>{t('action.workshop')}</button>
        <StopClock since={row.firstSeenMs} atLeast />
      </StageHead>
      <div data-testid="for-you-task-ask" className="mt-4 flex max-h-[64cqh] flex-col">
        <TaskAnswer view={view} isLarge isOutsideWork terminal={null} focusBelow={onLeaveCard} titleRef={titleRef} />
      </div>
    </StageItem>
  );
}

/**
 * An agent waiting in a worktree. Of a session that Atlas did not start it holds only what the session
 * and worktree lists say (decision 37ad7ca2); the agent of a task tells Atlas its question itself.
 */
function SessionStage({ row, onOpen }: { row: ForYouSessionRow; onOpen: (row: ForYouRow) => void }) {
  const t = useTranslations('forYou');
  const facts: Fact[] = [...usePlaceFacts(row), { id: 'asks', label: t('fact.asks'), value: row.asks || t('session.unread') }];
  return (
    <StageCard
      head={
        <StageHead kind="session" name="Claude Code" detail={row.task?.name}>
          <StopClock since={row.firstSeenMs} atLeast />
        </StageHead>
      }
      ask={row.task === null ? t(`session.waits.${row.state}`, { worktree: row.worktree }) : t(`session.row.${row.state}`)}
      foot={<StageAct action={<OpenButton row={row} onOpen={onOpen}>{t('action.workshop')}</OpenButton>}>{t(row.task === null ? 'consequence.workshop' : 'consequence.task')}</StageAct>}
    >
      <FactRows facts={facts} />
    </StageCard>
  );
}
