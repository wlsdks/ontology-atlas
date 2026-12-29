import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { displayFolderPath } from '@/shared/lib/vault-folder/display-folder-path';
import type { HarnessImproveProposal } from '@/shared/lib/harness-improve/tauri-harness-improve';
import { Button, KeyMark } from '@/shared/ui';

import { autoPullAsk, type ForYouAutoPullRow, type ForYouCutOffRow, type ForYouRow, type ForYouSessionRow } from '../model/for-you-row';
import { CutOffStage } from './CutOffStage';
import { AskStage, type RequestAnswers } from './AskStage';
import { useRowTitle } from './ForYouQueue';
import { ProposalStage, type ForYouKeepState } from './ProposalStage';
import { KeptStage } from './question/KeptStage';
import { QuestionStage, type QuestionStageProps } from './question/QuestionStage';
import { FactRows, KEYED, StageAct, StageCard, StageHead, StopClock, type Fact } from './stage-parts';

export interface StageProps {
  row: ForYouRow;
  nowMs: number;
  onOpen: (row: ForYouRow) => void;
  onDismiss: (row: ForYouCutOffRow) => void;
  onNotNow?: (proposal: HarnessImproveProposal) => void;
  onKeep?: (proposal: HarnessImproveProposal) => void;
  keepState: ForYouKeepState;
  requests: RequestAnswers;
  question: Omit<QuestionStageProps, 'row' | 'leaving'>;
  memoryPath: string | null;
  /** The item just left, still fading: it takes no part in reading or testing the page. */
  leaving?: boolean;
}

/**
 * The open item, in one form for every kind: who asks, the ask, the answers and what each does, then
 * what stands behind it. The section is the size its top inset is measured against.
 */
export function ForYouStage({ row, leaving = false, ...props }: StageProps) {
  const title = useRowTitle()(row);
  return (
    <section data-testid={leaving ? 'for-you-detail-leaving' : 'for-you-detail'} data-row-kind={row.kind} aria-label={title} className="flex h-full min-h-0 min-w-0 flex-col [container-type:size]">
      <RowStage row={row} leaving={leaving} {...props} />
    </section>
  );
}

function RowStage({ row, nowMs, onOpen, onDismiss, onNotNow, onKeep, keepState, requests, question, memoryPath, leaving }: StageProps) {
  switch (row.kind) {
    case 'harness':
      return <ProposalStage row={row} nowMs={nowMs} onOpen={onOpen} onNotNow={onNotNow} onKeep={onKeep} keepState={keepState} memoryPath={memoryPath} />;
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
      return <SessionStage row={row} onOpen={onOpen} />;
  }
}

function OpenButton({ row, onOpen, children }: { row: ForYouRow; onOpen: (row: ForYouRow) => void; children: ReactNode }) {
  return (
    <Button variant="primary" size="sm" className={KEYED} data-testid="for-you-action" onClick={() => onOpen(row)}>
      {children}
      <KeyMark>↵</KeyMark>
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

/**
 * A Claude Code session waiting in a worktree. Atlas never reads what it asks (decision 37ad7ca2),
 * so it holds what the session and worktree lists say: which worktree, what it waits for and
 * since when.
 */
function SessionStage({ row, onOpen }: { row: ForYouSessionRow; onOpen: (row: ForYouRow) => void }) {
  const t = useTranslations('forYou');
  const facts: Fact[] = [
    ...(row.branch && row.branch !== row.worktree ? [{ id: 'branch', label: t('fact.branch'), value: row.branch, mono: true }] : []),
    ...(row.path ? [{ id: 'folder', label: t('fact.folder'), value: displayFolderPath(row.path), title: row.path, mono: true }] : []),
    { id: 'asks', label: t('fact.asks'), value: t('session.unread') },
  ];
  return (
    <StageCard
      head={
        <StageHead kind="session" name="Claude Code">
          <StopClock since={row.firstSeenMs} atLeast />
        </StageHead>
      }
      ask={t(`session.waits.${row.state}`, { worktree: row.worktree })}
      foot={<StageAct action={<OpenButton row={row} onOpen={onOpen}>{t('action.workshop')}</OpenButton>}>{t('consequence.workshop')}</StageAct>}
    >
      <FactRows facts={facts} />
    </StageCard>
  );
}
