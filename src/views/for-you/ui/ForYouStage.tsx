import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { displayFolderPath } from '@/features/vault-switch';
import type { HarnessImproveProposal } from '@/shared/lib/harness-improve/tauri-harness-improve';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';

import { conceptNameOf, type ForYouKeptRow, type ForYouRow, type ForYouSessionRow } from '../model/for-you-row';
import { AskStage, type RequestAnswers } from './AskStage';
import { documentSays, DocumentSections } from './DocumentText';
import { useRowTitle } from './ForYouQueue';
import { ProposalStage, type ForYouKeepState } from './ProposalStage';
import { DocumentHead } from './question/DocumentHead';
import { QuestionStage, type ForYouAnswers, type QuestionStageProps } from './question/QuestionStage';
import { FactRows, KEYED, KeyMark, PRIMARY, SECONDARY, StageAct, StageAsk, StageCard, StageHead, StageInset, STAGE_LINK, StopClock, TERTIARY, type Fact } from './stage-parts';

export interface StageProps {
  row: ForYouRow;
  nowMs: number;
  onOpen: (row: ForYouRow) => void;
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
 * The open item. A long document runs down the whole sheet; everything shorter is one card on its
 * centre. Either way: who asks, the ask, the exact thing it is about, then the button and what it does.
 */
export function ForYouStage({ row, leaving = false, ...props }: StageProps) {
  const title = useRowTitle()(row);
  return (
    <section data-testid={leaving ? 'for-you-detail-leaving' : 'for-you-detail'} data-row-kind={row.kind} aria-label={title} className="flex h-full min-h-0 min-w-0 flex-col">
      <RowStage row={row} leaving={leaving} {...props} />
    </section>
  );
}

function RowStage({ row, nowMs, onOpen, onNotNow, onKeep, keepState, requests, question, memoryPath, leaving }: StageProps) {
  switch (row.kind) {
    case 'harness':
      return <ProposalStage row={row} nowMs={nowMs} onOpen={onOpen} onNotNow={onNotNow} onKeep={onKeep} keepState={keepState} memoryPath={memoryPath} />;
    case 'question':
      return <QuestionStage row={row} leaving={leaving} {...question} />;
    case 'kept':
      return <KeptStage row={row} onOpen={onOpen} answers={question.answers} />;
    case 'ask':
      return <AskStage row={row} onOpen={onOpen} requests={requests} />;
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

function KeptStage({ row, onOpen, answers }: { row: ForYouKeptRow; onOpen: (row: ForYouRow) => void; answers: ForYouAnswers }) {
  const t = useTranslations('forYou');
  const { document, note, questions } = row;
  return (
    <StageCard
      head={<DocumentHead row={row} detail={row.domain} />}
      foot={<OpenButton row={row} onOpen={onOpen}>{t('action.document')}</OpenButton>}
    >
      <StageAsk>{t('decide.kept', { concept: conceptNameOf(row) })}</StageAsk>
      {note || questions.length ? (
        <StageInset label={questions.length ? t(note ? 'artifact.kept' : 'artifact.question') : undefined}>
          {note ? <p data-testid="for-you-advice" className={cn('break-keep text-body-lg leading-body-lg', SECONDARY)}>{t('kept.note', { note })}</p> : null}
          {questions.length ? (
            <ul data-testid="for-you-evidence" className={cn('flex flex-col gap-2', note && 'mt-3')}>
              {questions.map((question) => (
                <li key={question.line} className="flex items-baseline justify-between gap-4">
                  <span className={cn('min-w-0 break-keep text-reading leading-prose', PRIMARY)}>{question.statement}</span>
                  <span className="flex flex-none items-baseline gap-4">
                    {answers.draftOf({ slug: row.slug, statement: question.statement }).trim() ? (
                      <button type="button" data-testid="for-you-go-on" className={STAGE_LINK} onClick={() => answers.onGoOn(row.slug, question.line)}>
                        {t('answer.goOn')}
                      </button>
                    ) : null}
                    <span className={cn('text-label leading-label tabular-nums', TERTIARY)}>{t('questionLine', { line: question.line })}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </StageInset>
      ) : null}
      {documentSays(document) ? (
        <div className="mt-6 border-t border-[color:var(--color-divider)] pt-5">
          <DocumentSections document={document} />
        </div>
      ) : null}
    </StageCard>
  );
}

/**
 * A Claude Code session waiting in a worktree. Atlas never reads what it asks (decision 37ad7ca2),
 * so the card holds what the session and worktree lists say: which worktree, what it waits for and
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
        <StageHead glyph="agents" name="Claude Code">
          <StopClock since={row.firstSeenMs} atLeast />
        </StageHead>
      }
      foot={<StageAct action={<OpenButton row={row} onOpen={onOpen}>{t('action.workshop')}</OpenButton>}>{t('consequence.workshop')}</StageAct>}
    >
      <StageAsk>{t(`session.waits.${row.state}`, { worktree: row.worktree })}</StageAsk>
      <FactRows facts={facts} ruled className="mt-5" />
    </StageCard>
  );
}
