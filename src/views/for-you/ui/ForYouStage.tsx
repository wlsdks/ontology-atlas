import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { displayFolderPath } from '@/shared/lib/vault-folder/display-folder-path';
import type { HarnessImproveProposal } from '@/shared/lib/harness-improve/tauri-harness-improve';
import { cn } from '@/shared/lib/cn';
import { Button, KeyMark } from '@/shared/ui';

import { type ForYouCutOffRow, type ForYouKeptRow, type ForYouRow, type ForYouSessionRow } from '../model/for-you-row';
import { CutOffStage } from './CutOffStage';
import { AskStage, type RequestAnswers } from './AskStage';
import { documentSays, DocumentSections } from './DocumentText';
import { useRowTitle } from './ForYouQueue';
import { ProposalStage, type ForYouKeepState } from './ProposalStage';
import { DocumentHead } from './question/DocumentHead';
import { QuestionStage, type QuestionStageProps } from './question/QuestionStage';
import { FactRows, KEYED, SECONDARY, StageAct, StageAsk, StageCard, StageHead, StageItem, StopClock, TERTIARY, type Fact } from './stage-parts';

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
      return <KeptStage row={row} onOpen={onOpen} />;
    case 'ask':
      return <AskStage row={row} onOpen={onOpen} requests={requests} />;
    case 'cutOff':
      return <CutOffStage row={row} nowMs={nowMs} onOpen={onOpen} onDismiss={onDismiss} />;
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

/** A document the person decides: what is to decide, the way into it, then what it says now. */
function KeptStage({ row, onOpen }: { row: ForYouKeptRow; onOpen: (row: ForYouRow) => void }) {
  const t = useTranslations('forYou');
  const title = useRowTitle()(row);
  const { document, note, questions } = row;
  const others = note ? questions : questions.slice(1);
  let behind: ReactNode = null;
  if (documentSays(document)) behind = <DocumentSections document={document} />;
  // With nothing else to go by, the headline says so itself.
  else if (document === null && (note || questions.length)) behind = <p data-testid="for-you-unread" className={cn('break-keep text-body leading-body', TERTIARY)}>{t('kept.unread')}</p>;
  return (
    <StageItem testId="for-you-sheet" behind={behind}>
      <DocumentHead row={row} />
      <StageAsk>{title}</StageAsk>
      {others.length ? (
        <ul data-testid="for-you-others" className={cn('mt-4 flex max-w-[var(--measure-prose)] flex-col gap-2 break-keep text-body-lg leading-body-lg [overflow-wrap:anywhere]', SECONDARY)}>
          {others.map((question) => <li key={question.line}>{question.statement}</li>)}
        </ul>
      ) : null}
      <div className="mt-6"><StageAct action={<OpenButton row={row} onOpen={onOpen}>{t('action.decide')}</OpenButton>}>{t('kept.does', { open: questions.length ? 'yes' : 'no' })}</StageAct></div>
    </StageItem>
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
    ...(row.branch ? [{ id: 'branch', label: t('fact.branch'), value: row.branch, mono: true }] : []),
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
