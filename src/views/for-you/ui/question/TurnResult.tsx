import { useId, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { useWorkRunElapsed } from '@/features/work-run';
import type { AnswerPassage } from '@/features/question-answer';
import { cn } from '@/shared/lib/cn';
import { WorkGlyph } from '@/shared/motion/status-glyphs/WorkGlyph';
import { Button } from '@/shared/ui';
import { useUndoStopWords, type AnswerTurn, type FolderAgents } from '@/widgets/agent-talk-panel';

import { addedWords, answerSectionOf, isUnderWay, type AnswerSection, type AnswerStage } from '../../model/answer-turn';
import type { ForYouQuestionRow } from '../../model/for-you-row';
import { openingWords } from '../../model/opening-words';
import { STAMP, WrittenLine } from '../WrittenLine';
import { ACT_LINK, PRIMARY, SECONDARY, TERTIARY } from '../stage-parts';

const CAPTION = {
  connecting: 'turn.connecting',
  writing: 'turn.writing',
  asking: 'turn.asking',
  written: 'turn.written',
  keptOpen: 'turn.keptOpen',
  notWritten: 'turn.notWritten',
  lost: 'turn.lost',
  unchanged: 'turn.unchanged',
  partly: 'turn.partly',
  unread: 'turn.unread',
  undone: 'turn.undone',
} as const satisfies Record<Exclude<AnswerStage, 'planned'>, string>;

/** What the document half calls each list. A line's list is part of what it says: read alone, one under Excludes says the opposite. */
const LIST = { Includes: 'document.includes', Excludes: 'document.excludes', Uncertainty: 'turn.unverifiedList' } as const satisfies Record<AnswerSection, string>;

const WATCH_DOT = <span className="size-2 rounded-full bg-[color:var(--workshop-watch)]" />;
/** Where an agent works, or the person has something to do or look at. */
const MARK: Partial<Record<AnswerStage, ReactNode>> = {
  connecting: <WorkGlyph phase="running" inControl />,
  writing: <WorkGlyph phase="running" inControl />,
  asking: WATCH_DOT,
  keptOpen: WATCH_DOT,
  lost: WATCH_DOT,
  partly: WATCH_DOT,
  unread: WATCH_DOT,
};

/** What the turn does now or came to, in one line a screen reader hears change; `swap` fades in what a new stage puts here. */
export function TurnCaption({ row, stage, turn, swap }: { row: ForYouQuestionRow; stage: Exclude<AnswerStage, 'planned'>; turn: AnswerTurn; swap?: string }) {
  const t = useTranslations('forYou');
  const running = isUnderWay(turn);
  const list = stage === 'written' ? answerSectionOf(row.document, turn.passage) : null;
  const elapsed = useWorkRunElapsed(running ? { phase: 'running', startedAt: turn.startedAt, endedAt: turn.endedAt } : null);
  return (
    <p role="status" data-testid="for-you-turn" data-answer-stage={stage} className={cn('flex min-w-0 items-center gap-2 break-keep text-body leading-body', stage === 'written' ? TERTIARY : cn('font-[var(--font-weight-emphasis)]', PRIMARY))}>
      <span key={stage} className={cn('flex min-w-0 items-center gap-2', swap)}>
        {MARK[stage] ? <span className="grid flex-none place-items-center">{MARK[stage]}</span> : null}
        <span className="min-w-0">{list ? t('turn.writtenUnder', { list: t(LIST[list]) }) : t(CAPTION[stage], { agent: turn.agent })}</span>
      </span>
      {running ? <span className={cn('flex-none font-normal tabular-nums', TERTIARY)}>{elapsed}</span> : null}
    </p>
  );
}

/** The opening of the agent's closing words; the rest is in the conversation. */
function Said({ turn }: { turn: AnswerTurn }) {
  const t = useTranslations('forYou');
  if (!turn.said) return null;
  return (
    <blockquote data-testid="for-you-said" className={cn('line-clamp-4 break-keep text-body leading-body [overflow-wrap:anywhere]', SECONDARY)}>
      <span className="sr-only">{t('turn.said', { agent: turn.agent })}: </span>
      “<WrittenLine text={openingWords(turn.said)} codeClassName="text-label" />”
    </blockquote>
  );
}

/** `isDated` prints the mark as the file has it, where no line says the day. */
function Passage({ passage, row, code, isDated }: { passage: AnswerPassage; row: ForYouQuestionRow; code: string; isDated: boolean }) {
  return (
    <span data-testid="for-you-passage">
      <WrittenLine text={addedWords(passage, row.asSent?.document ?? null, row.statement)} codeClassName={code} />{isDated ? <> <span className={STAMP}>{passage.stamp}</span></> : null}
    </span>
  );
}

/** Beside Undo: what it waits for, what stopped it, or the files it puts back besides the question's own document. */
function UndoSays({ id, row, turn, folder }: { id: string; row: ForYouQuestionRow; turn: AnswerTurn; folder: FolderAgents }) {
  const t = useTranslations('forYou');
  const stopWords = useUndoStopWords();
  const line = 'basis-full break-keep text-body leading-body [overflow-wrap:anywhere]';
  if (folder !== 'free') return <p id={id} data-testid="for-you-undo-waits" className={cn(line, TERTIARY)}>{t(`turn.undoWaits.${folder}`)}</p>;
  if (typeof turn.undo === 'object') {
    const { undo } = turn;
    return (
      <p id={id} role="alert" data-testid="for-you-undo-refused" className={cn(line, 'text-[color:var(--color-status-warning)]')}>
        {undo.some ? `${t('turn.undoPartly')} ` : null}
        {stopWords(undo) ?? t('turn.undoFailed')}
      </p>
    );
  }
  const [first, second = '', ...more] = turn.undoFiles.filter((file) => file !== `${row.slug}.md`);
  if (first === undefined) return null;
  return (
    <p id={id} data-testid="for-you-undo-also" className={cn(line, TERTIARY)}>
      {t('turn.undoAlso', { count: more.length + (second ? 2 : 1), first, second, more: more.length })}
    </p>
  );
}

/** Under a finished turn's caption: what the document holds of the answer, and what the agent said where it did not simply write it. */
export function TurnFound({ row, stage, turn }: { row: ForYouQuestionRow; stage: AnswerStage; turn: AnswerTurn }) {
  if (isUnderWay(turn) || stage === 'undone') return null;
  const { passage } = turn;
  return (
    <div data-testid="for-you-found" className="grid gap-2.5">
      {passage ? <p className={cn('break-keep text-body-lg leading-body-lg [overflow-wrap:anywhere]', PRIMARY)}><Passage passage={passage} row={row} code="text-body" isDated={stage !== 'written'} /></p> : null}
      {stage === 'written' ? null : <Said turn={turn} />}
      {stage === 'notWritten' || stage === 'unchanged' || passage?.text.trim() === turn.typed.trim() ? null : <p data-testid="for-you-own" className={cn('break-keep text-body leading-body [overflow-wrap:anywhere]', TERTIARY)}><OwnWords typed={turn.typed} /></p>}
    </div>
  );
}

function OwnWords({ typed }: { typed: string }) {
  const t = useTranslations('forYou');
  return (
    <>
      <span className={cn('mr-2 font-[var(--font-weight-signature)]', SECONDARY)}>{t('answer.yours')}</span>
      <span data-testid="for-you-typed" className="whitespace-pre-wrap">{typed}</span>
    </>
  );
}

export interface AgentActions {
  onCancel: () => void;
  onStop: () => void;
  onUndo: () => void;
  /** Selects the request the turn stands on; `null` when its row is not in the queue. */
  onSeeRequest: (() => void) | null;
}

/** What can be done to the agent's part: stop it, answer it, or take it back. */
export function AgentActs({ row, stage, turn, folder, ...on }: AgentActions & { row: ForYouQuestionRow; stage: AnswerStage; turn: AnswerTurn; folder: FolderAgents }) {
  const t = useTranslations('forYou');
  const tUndo = useTranslations('agentUndo');
  const undoSays = useId();
  const quiet = (testId: string, label: string, onClick: () => void, extra: { disabled?: boolean; title?: string; 'aria-describedby'?: string } = {}) => (
    <Button variant="outline" size="md" data-testid={testId} className="flex-none" onClick={onClick} {...extra}>{label}</Button>
  );
  const settled = turn.phase === 'settled';
  // After a stop short the same press goes on with what is left. The store takes nothing back while an agent works in the folder.
  const canUndo = settled && turn.undo !== 'none';
  return (
    <div data-testid="for-you-agent-acts" className="flex min-h-10 flex-wrap items-center gap-x-4 gap-y-2 empty:hidden">
      {stage === 'connecting' ? quiet('for-you-cancel', t('turn.cancel'), on.onCancel) : null}
      {stage === 'asking' && on.onSeeRequest ? quiet('for-you-see-request', t('turn.seeRequest'), on.onSeeRequest) : null}
      {stage === 'writing' ? quiet('for-you-stop', t('turn.stop'), on.onStop, { disabled: turn.phase !== 'writing' }) : null}
      {canUndo ? quiet('for-you-undo', tUndo(turn.undo === 'running' ? 'undoing' : 'undo'), on.onUndo, { disabled: turn.undo === 'running' || folder !== 'free', title: t('turn.undoDoes'), 'aria-describedby': undoSays }) : null}
      {canUndo ? <UndoSays id={undoSays} row={row} turn={turn} folder={folder} /> : null}
    </div>
  );
}

/** The way to the conversation the answer went through. */
export function ConversationLink({ onOpen }: { onOpen: () => void }) {
  const t = useTranslations('forYou');
  return <button type="button" data-testid="for-you-see-conversation" className={ACT_LINK} onClick={onOpen}>{t('turn.conversation')}</button>;
}
