import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { topologyProjectAddress } from '@/entities/project';
import { displayFolderPath } from '@/features/vault-switch';
import type { HarnessImproveProposal } from '@/shared/lib/harness-improve/tauri-harness-improve';
import { cn } from '@/shared/lib/cn';
import { Button, controlClass } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';

import { conceptNameOf, opensAsSheet, type ForYouAskRow, type ForYouKeptRow, type ForYouQuestionRow, type ForYouRow, type ForYouSessionRow } from '../model/for-you-row';
import { documentSays, DocumentSections } from './DocumentText';
import { conceptLineOf, useRowTitle } from './ForYouQueue';
import { ProposalStage, type ForYouKeepState } from './ProposalStage';
import { FactRows, KEYED, KeyMark, PRIMARY, SECONDARY, StageAct, StageAsk, StageCard, StageHead, StageInset, StageSheet, StopClock, TERTIARY, type Fact } from './stage-parts';

export interface StageProps {
  row: ForYouRow;
  nowMs: number;
  onOpen: (row: ForYouRow) => void;
  onNotNow?: (proposal: HarnessImproveProposal) => void;
  onKeep?: (proposal: HarnessImproveProposal) => void;
  keepState: ForYouKeepState;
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
      <RowStage row={row} {...props} />
    </section>
  );
}

function RowStage({ row, nowMs, onOpen, onNotNow, onKeep, keepState, memoryPath }: Omit<StageProps, 'leaving'>) {
  switch (row.kind) {
    case 'harness':
      return <ProposalStage row={row} nowMs={nowMs} onOpen={onOpen} onNotNow={onNotNow} onKeep={onKeep} keepState={keepState} memoryPath={memoryPath} />;
    case 'question':
      return <QuestionStage row={row} onOpen={onOpen} />;
    case 'kept':
      return <KeptStage row={row} onOpen={onOpen} />;
    case 'ask':
      return <AskStage row={row} onOpen={onOpen} />;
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

/** Which document the row sits in, and the way to it on the map; a narrow sheet drops the folder. */
function DocumentHead({ row, detail }: { row: ForYouKeptRow | ForYouQuestionRow; detail: string | null }) {
  const t = useTranslations('forYou');
  const cut = row.slug.lastIndexOf('/') + 1;
  return (
    <StageHead glyph="unknowns" name={t('groupQuestions')} detail={detail}>
      <span title={row.slug} className="min-w-0 truncate text-label leading-label">
        <span className="font-mono">
          <span className="hidden @min-[1101px]/for-you:inline">{row.slug.slice(0, cut)}</span>
          {row.slug.slice(cut)}
        </span>
        {row.kind === 'question' && row.line !== null ? <span data-testid="for-you-line"> · {t('questionLine', { line: row.line })}</span> : null}
      </span>
      <Link
        {...topologyProjectAddress(row.slug)}
        data-testid="for-you-map"
        className={controlClass({ shape: 'link', size: 'md', tone: 'secondary', hoverInk: 'strong', className: 'flex-none underline decoration-[color:var(--color-border-strong)] underline-offset-4' })}
      >
        {t('action.map')}
      </Link>
    </StageHead>
  );
}

function QuestionStage({ row, onOpen }: { row: ForYouQuestionRow; onOpen: (row: ForYouRow) => void }) {
  const t = useTranslations('forYou');
  const { document } = row;
  const sheet = opensAsSheet(row);
  const Form = sheet ? StageSheet : StageCard;
  return (
    <Form
      // The concept's name stands over its definition; without one the head carries it.
      head={<DocumentHead row={row} detail={document?.definition ? row.domain : conceptLineOf(row)} />}
      foot={<StageAct testId="for-you-yes" action={<OpenButton row={row} onOpen={onOpen}>{t('action.unknowns')}</OpenButton>}>{t('consequence.answer')}</StageAct>}
    >
      <h2 data-testid="for-you-quote" className={cn('text-balance break-keep [overflow-wrap:anywhere] text-hero leading-hero-lg font-[var(--font-weight-signature)]', PRIMARY)}>
        {row.statement}
      </h2>
      {documentSays(document) ? (
        <div className={cn('border-t border-[color:var(--color-divider)]', sheet ? 'mt-7 pt-6' : 'mt-6 pt-5')}>
          <DocumentSections document={document} name={conceptNameOf(row)} spread={sheet} />
        </div>
      ) : null}
    </Form>
  );
}

function KeptStage({ row, onOpen }: { row: ForYouKeptRow; onOpen: (row: ForYouRow) => void }) {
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
                  <span className={cn('flex-none text-label leading-label tabular-nums', TERTIARY)}>{t('questionLine', { line: question.line })}</span>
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

/** An Atlas agent stopped on a permission card, which answers it: the whole command and where it runs. */
function AskStage({ row, onOpen }: { row: ForYouAskRow; onOpen: (row: ForYouRow) => void }) {
  const t = useTranslations('forYou');
  const subject = row.command ?? row.target;
  const facts: Fact[] = [
    ...(row.request ? [{ id: 'task', label: t('fact.task'), value: row.request }] : []),
    { id: 'allow', label: t('consequence.allow.when'), value: t('consequence.allow.then', { agent: row.agent }) },
    { id: 'reject', label: t('consequence.reject.when'), value: t('consequence.reject.then', { agent: row.agent }) },
  ];
  return (
    <StageCard
      head={
        <StageHead glyph="agents" name={row.agent} detail={t('ask.where')}>
          <StopClock since={row.since} />
        </StageHead>
      }
      foot={<StageAct action={<OpenButton row={row} onOpen={onOpen}>{t('action.conversation')}</OpenButton>}>{t('askInCard')}</StageAct>}
    >
      <StageAsk>{t(`decide.${row.action}`)}</StageAsk>
      {subject ? (
        <StageInset className="mb-2" label={row.cwd ? <span title={row.cwd} className="font-mono">{displayFolderPath(row.cwd)}</span> : undefined}>
          <p className={cn('flex font-mono text-title leading-title', PRIMARY)}>
            {row.action === 'execute' ? <span aria-hidden className="mr-3 flex-none text-[color:var(--color-text-quaternary)]">$</span> : null}
            <span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{subject}</span>
          </p>
        </StageInset>
      ) : null}
      <FactRows facts={facts} ruled={!subject} className={subject ? undefined : 'mt-5'} />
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
