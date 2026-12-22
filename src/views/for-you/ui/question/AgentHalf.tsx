import { useId, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { useWorkRunElapsed } from '@/features/work-run';
import type { AnswerPassage } from '@/features/question-answer';
import { cn } from '@/shared/lib/cn';
import { DrawnCheck } from '@/shared/motion/status-glyphs/DrawnCheck';
import { WorkGlyph } from '@/shared/motion/status-glyphs/WorkGlyph';
import { Button } from '@/shared/ui';
import type { AnswerTurn, FolderAgents } from '@/widgets/acp-chat-panel';

import { addedWords, answerSectionOf, isUnderWay, type AnswerSection, type AnswerStage } from '../../model/answer-turn';
import type { ForYouQuestionRow } from '../../model/for-you-row';
import { openingWords } from '../../model/opening-words';
import { STAMP, WrittenLine } from '../DocumentText';
import { ACT_LINK, PRIMARY, QUIET_BUTTON, SECONDARY, TERTIARY } from '../stage-parts';
import { ChangeLine, PlannedChange } from './ChangeLines';
import { TurnSteps } from './TurnSteps';

/** The line over a half: what it holds, and at the right the file or the time. */
export function HalfCaption({ mark, strong = false, className, right, children }: { mark?: ReactNode; strong?: boolean; className?: string; right?: ReactNode; children: ReactNode }) {
  return (
    <div className={cn('flex min-h-5 min-w-0 items-center gap-2 text-label leading-label', className)}>
      {mark ? <span className="grid flex-none place-items-center">{mark}</span> : null}
      <span className={cn('min-w-0 break-keep font-[var(--font-weight-emphasis)]', strong ? PRIMARY : SECONDARY)}>{children}</span>
      {right ? <span className={cn('ml-auto flex-none pl-3', TERTIARY)}>{right}</span> : null}
    </div>
  );
}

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
/** Where the person has something to do or look at; an answer that landed has its check. */
const MARK: Partial<Record<AnswerStage, ReactNode>> = {
  connecting: <WorkGlyph phase="running" inControl />,
  writing: <WorkGlyph phase="running" inControl />,
  asking: WATCH_DOT,
  written: <span className="text-[color:var(--color-status-success)]"><DrawnCheck size={14} settle /></span>,
  keptOpen: WATCH_DOT,
  lost: WATCH_DOT,
  partly: WATCH_DOT,
  unread: WATCH_DOT,
};

/** `swap` fades in what a new stage puts here; the line itself stays, so a screen reader hears each change. */
export function AgentCaption({ row, stage, turn, swap }: { row: ForYouQuestionRow; stage: AnswerStage; turn: AnswerTurn | null; swap?: string }) {
  const t = useTranslations('forYou');
  const tAnswer = useTranslations('unknowns');
  const running = isUnderWay(turn);
  const list = stage === 'written' ? answerSectionOf(row.document, turn?.passage ?? null) : null;
  const says = () => {
    if (stage === 'planned') return tAnswer('diffLabel');
    return list ? t('turn.writtenUnder', { list: t(LIST[list]) }) : t(CAPTION[stage], { agent: turn?.agent ?? '' });
  };
  const elapsed = useWorkRunElapsed(turn && running ? { phase: 'running', startedAt: turn.startedAt, endedAt: turn.endedAt } : null);
  return (
    <HalfCaption
      mark={MARK[stage] ? <span key={stage} className={cn('grid place-items-center', swap)}>{MARK[stage]}</span> : null}
      strong={stage !== 'planned'}
      className="mb-2"
      right={running ? <span className="tabular-nums">{elapsed}</span> : stage === 'planned' || stage === 'written' ? <span className="font-mono">{row.slug.split('/').at(-1)}.md</span> : null}
    >
      <span role="status" data-testid="for-you-turn" data-answer-stage={stage}>
        <span key={stage} className={cn('inline-block', swap)}>{says()}</span>
      </span>
    </HalfCaption>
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

function Passage({ passage, row, code }: { passage: AnswerPassage; row: ForYouQuestionRow; code: string }) {
  return (
    <span data-testid="for-you-passage">
      <WrittenLine text={addedWords(passage.text, row.asSent?.document ?? null, row.statement)} codeClassName={code} /> <span className={STAMP}>{passage.stamp}</span>
    </span>
  );
}

const HELD_BACK = { edited: 'refused', unsaved: 'refusedUnsaved', laterWrite: 'refusedLaterWrite', letterCase: 'refusedLetterCase' } as const;

/** Beside Undo: what it waits for, what stopped it, or the files it puts back besides the question's own document. */
function UndoSays({ id, row, turn, folder }: { id: string; row: ForYouQuestionRow; turn: AnswerTurn; folder: FolderAgents }) {
  const t = useTranslations('forYou');
  const tUndo = useTranslations('agentUndo');
  const line = 'basis-full break-keep text-body leading-body [overflow-wrap:anywhere]';
  if (folder !== 'free') return <p id={id} data-testid="for-you-undo-waits" className={cn(line, TERTIARY)}>{t(`turn.undoWaits.${folder}`)}</p>;
  if (typeof turn.undo === 'object') {
    const { undo } = turn;
    return (
      <p id={id} role="alert" data-testid="for-you-undo-refused" className={cn(line, 'text-[color:var(--color-status-warning)]')}>
        {undo.some ? `${t('turn.undoPartly')} ` : null}
        {'refused' in undo && undo.file !== null ? tUndo(HELD_BACK[undo.refused], { paths: undo.file })
          : 'failed' in undo && undo.failed === 'turn-running' && !undo.some ? tUndo('failed', { reason: tUndo('reason.turnRunning') })
            : t('turn.undoFailed')}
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

/** What the agent is asked, does or did, under its caption. */
export function AgentBody({ row, stage, turn, answer }: { row: ForYouQuestionRow; stage: AnswerStage; turn: AnswerTurn | null; answer: string }) {
  const t = useTranslations('forYou');
  const tAnswer = useTranslations('unknowns');
  if (turn === null || stage === 'planned' || stage === 'connecting') return <PlannedChange row={row} answer={turn?.typed ?? answer} />;
  const { passage } = turn;
  const list = answerSectionOf(row.document, passage);
  const lines = {
    running: (
      <>
        <TurnSteps steps={turn.steps} />
        {turn.undoable === false ? <p className={cn('break-keep text-body leading-body', TERTIARY)}>{t('turn.noUndo')}</p> : null}
      </>
    ),
    written: passage ? <p className={cn('break-keep text-body-lg leading-body-lg [overflow-wrap:anywhere]', PRIMARY)}><Passage passage={passage} row={row} code="text-body" /></p> : null,
    keptOpen: (
      <>
        <Said turn={turn} />
        {passage ? (
          <ChangeLine sign="+" where={t('questionLine', { line: passage.line })} under={<OwnWords typed={turn.typed} />}>
            <span className={PRIMARY}><Passage passage={passage} row={row} code="text-label" /></span>
          </ChangeLine>
        ) : <p className={cn('break-keep text-body leading-body [overflow-wrap:anywhere]', TERTIARY)}><OwnWords typed={turn.typed} /></p>}
      </>
    ),
    // While the answer can go again from here, what the agent will be asked stands under what it said.
    again: (
      <>
        {stage === 'undone' ? null : <Said turn={turn} />}
        {row.gone ? null : (
          <div className="grid gap-2">
            <p className={cn('text-label leading-label', TERTIARY)}>{tAnswer('diffLabel')}</p>
            <PlannedChange row={row} answer={answer} conditions={false} />
          </div>
        )}
      </>
    ),
    ended: (
      <>
        <Said turn={turn} />
        {passage ? <ChangeLine sign="+" where={list ? t(LIST[list]) : t('questionLine', { line: passage.line })}><span className={PRIMARY}><Passage passage={passage} row={row} code="text-label" /></span></ChangeLine> : null}
      </>
    ),
  };
  const kind = stage === 'writing' || stage === 'asking' ? 'running' : stage === 'written' || stage === 'keptOpen' ? stage : stage === 'notWritten' || stage === 'unchanged' || stage === 'undone' ? 'again' : 'ended';
  return <div className="grid content-start gap-2.5">{lines[kind]}</div>;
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
  onOpenDocument: () => void;
  /** `null` when the turn's conversation cannot be opened. */
  onOpenConversation: (() => void) | null;
}

/** What can be done to the agent's part: stop it, answer it, take it back, or look at what it did. */
export function AgentActs({ row, stage, turn, folder, className, ...on }: AgentActions & { row: ForYouQuestionRow; stage: AnswerStage; turn: AnswerTurn | null; folder: FolderAgents; className?: string }) {
  const t = useTranslations('forYou');
  const tUndo = useTranslations('agentUndo');
  const undoSays = useId();
  if (turn === null) return null;
  const quiet = (testId: string, label: string, onClick: () => void, extra: { disabled?: boolean; title?: string; 'aria-describedby'?: string } = {}) => (
    <Button variant="outline" size="sm" data-testid={testId} className={QUIET_BUTTON} onClick={onClick} {...extra}>{label}</Button>
  );
  const link = (testId: string, label: string, onClick: () => void) => (
    <button type="button" data-testid={testId} className={ACT_LINK} onClick={onClick}>{label}</button>
  );
  const settled = turn.phase === 'settled';
  // After a stop short the same press goes on with what is left. The store takes nothing back while an agent works in the folder.
  const canUndo = settled && turn.undo !== 'none';
  return (
    <div data-testid="for-you-agent-acts" className={cn('flex min-h-8 flex-wrap items-center gap-x-4 gap-y-2', className)}>
      {stage === 'connecting' ? quiet('for-you-cancel', t('turn.cancel'), on.onCancel) : null}
      {stage === 'asking' && on.onSeeRequest ? quiet('for-you-see-request', t('turn.seeRequest'), on.onSeeRequest) : null}
      {stage === 'writing' ? quiet('for-you-stop', t('turn.stop'), on.onStop, { disabled: turn.phase !== 'writing' }) : null}
      {canUndo ? quiet('for-you-undo', tUndo(turn.undo === 'running' ? 'undoing' : 'undo'), on.onUndo, { disabled: turn.undo === 'running' || folder !== 'free', title: t('turn.undoDoes'), 'aria-describedby': undoSays }) : null}
      {settled && turn.outcome !== 'unchanged' && turn.outcome !== 'notWritten' ? link('for-you-open-document', t('action.document'), on.onOpenDocument) : null}
      {on.onOpenConversation ? link('for-you-see-conversation', t('turn.conversation'), on.onOpenConversation) : null}
      {canUndo ? <UndoSays id={undoSays} row={row} turn={turn} folder={folder} /> : null}
    </div>
  );
}
