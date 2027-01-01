import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useFormatter, useLocale, useTranslations } from 'use-intl';

import { AnswerField, answerSendKey } from '@/features/question-answer';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { cn } from '@/shared/lib/cn';
import { firstPress } from '@/shared/lib/first-press';
import { todayStamp } from '@/shared/lib/organization/today-stamp';
import { Button, KeyMark } from '@/shared/ui';
import { LastStep, LeftCommands, useScreenWords, type AnswerSendResult, type AnswerTurn, type FolderAgents, type LeftCommand } from '@/widgets/agent-talk-panel';
import type { DocumentAnswerMarks } from '@/widgets/docs-vault';

import { answerSectionOf, answerStageOf, canLetGo, isPaired, isQuestionClosed, isResultHeld, isUnderWay } from '../../model/answer-turn';
import { askedAndWhy } from '../../model/asked-and-why';
import { conceptNameOf, forYouRowKey, type ForYouQuestionRow } from '../../model/for-you-row';
import { holdsReadersScript } from '../../model/reader-script';
import { settledDay } from '../../model/settled-day';
import type { KeptAnswers } from '../../model/use-kept-answers';
import { DocumentBehind } from '../DocumentBehind';
import { ACT_LINK, KEYED, SECONDARY, StageAsk, StageHead, StageItem, TERTIARY } from '../stage-parts';
import { MoveAnswer } from './MoveAnswer';
import { AgentActs, ConversationLink, TurnCaption, TurnFound, type AgentActions } from './TurnResult';

/** Why a press sent nothing while the question still stands. */
export type SendRefusal = Exclude<AnswerSendResult, 'sent' | 'gone'>;

/** Everything the page needs to answer a question from its own item. */
export interface ForYouAnswers {
  /** What the person writes into the documents kept for them. */
  kept: KeptAnswers;
  /** The agent that writes the answer; `null` when none is connected. */
  agent: string | null;
  /** Atlas is still looking for an agent, so it offers neither sending nor connecting one. */
  checking?: boolean;
  /** What Atlas's agents do in this folder: an answer goes only while they are `free`. */
  folder: FolderAgents;
  /** A command another conversation left running, which an answer sent now would end; an undo does not. */
  leftCommand?: LeftCommand | null;
  turnOf: (row: Pick<ForYouQuestionRow, 'slug' | 'statement'>) => AnswerTurn | null;
  draftOf: (row: Pick<ForYouQuestionRow, 'slug' | 'statement'>) => string;
  /** Why the last press sent nothing; `null` when it went, or nothing was pressed since. */
  refusedOf?: (row: Pick<ForYouQuestionRow, 'slug' | 'statement'>) => SendRefusal | null;
  onDraft: (row: ForYouQuestionRow, text: string) => void;
  /** The cursor came into the question's field: its item stays under it, whatever becomes of the question. */
  onEnterField: (row: ForYouQuestionRow) => void;
  /** Lets go of the words typed for a gone question. */
  onDiscard: (row: ForYouQuestionRow) => void;
  /** Puts back words a discard let go of. */
  onRestore: (row: ForYouQuestionRow, text: string) => void;
  /** Takes the words typed for a gone question to one that is still asked. */
  onMove: (from: ForYouQuestionRow, to: ForYouQuestionRow) => void;
  onSend: (row: ForYouQuestionRow) => void;
  /** The person went on to the next item from this one: its result, if it has one, is done with. */
  onMoveOn: (row: ForYouQuestionRow) => void;
  /** Lets go of the row's result at once, where no next item can be gone on to. */
  onDone: (row: ForYouQuestionRow) => void;
  onCancel: (turn: AnswerTurn) => void;
  onStop: (turn: AnswerTurn) => void;
  onUndo: (turn: AnswerTurn) => void;
  onOpenDocument: (row: ForYouQuestionRow) => void;
  /** Opens the conversation the row's answer went through; `null` when it cannot be opened. */
  conversationDoorOf: (row: ForYouQuestionRow) => (() => void) | null;
  onConnect: () => void;
}

export interface QuestionStageProps {
  row: ForYouQuestionRow;
  answers: ForYouAnswers;
  /** Puts the focus back on the question's row. */
  onLeaveField: () => void;
  /** Opens the next row; `null` on the last. */
  onNext: (() => void) | null;
  /** Ends the last row's result, which has no next item; `null` on every other row. */
  onDone: (() => void) | null;
  /** Discards the words typed for a question that is gone, and its item with them unless a result stands there. */
  onDiscard: () => void;
  /** The questions the words of a gone one can move to. */
  movesOf: (row: ForYouQuestionRow) => readonly ForYouQuestionRow[];
  /** Moves the words there and opens it with the cursor at their end. */
  onMove: (to: ForYouQuestionRow) => void;
  /** The item is fading out: it stays as it last stood, though its result is gone already. */
  leaving?: boolean;
  /** Selects the permission request a turn stands on; `null` when no row here holds it. */
  onSeeRequest: (turn: AnswerTurn) => (() => void) | null;
}

/** Fades the parts a turn replaces in place; the first ones are simply there. */
function useSwapped(key: string): string | undefined {
  const [held, setHeld] = useState({ key, swapped: false });
  if (held.key !== key) setHeld({ key, swapped: true });
  return held.swapped ? 'motion-swap-in' : undefined;
}

/** What `now` was when the item began to leave, and `now` itself until then. */
function useAsItStood<T>(leaving: boolean, now: T, isSame: (a: T, b: T) => boolean = Object.is): T {
  const [stood, setStood] = useState(now);
  if (!leaving && !isSame(stood, now)) setStood(now);
  return leaving ? stood : now;
}

const NO_ROWS: readonly ForYouQuestionRow[] = [];
const sameRows = (a: readonly ForYouQuestionRow[], b: readonly ForYouQuestionRow[]) => a.length === b.length && a.every((row, index) => row === b[index]);

/** Under the field or the result: the button, what it does, and at the right the way on. */
export const FOOT = 'mt-3.5 flex min-h-10 flex-wrap items-center gap-x-4 gap-y-2';

/**
 * A question over its document. Its own line in the text is left out while the ask above says it, and
 * stands struck through once an answer is typed, over what recording does.
 */
export function QuestionStage({ row, answers, onLeaveField, onNext, onDone, onDiscard, movesOf, onMove, leaving = false, onSeeRequest }: QuestionStageProps) {
  const t = useTranslations('forYou');
  const tAnswer = useTranslations('unknowns');
  const tCard = useTranslations('workCard');
  const format = useFormatter();
  const locale = useLocale();
  const id = useId();
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const turn = useAsItStood(leaving, answers.turnOf(row));
  const last = useAsItStood(leaving, onNext === null);
  const stage = answerStageOf(turn);
  const underWay = isUnderWay(turn);
  const answered = isPaired(stage);
  const draft = useAsItStood(leaving, answers.draftOf(row));
  const swap = useSwapped(stage === 'asking' ? 'writing' : stage);
  const gone = isQuestionClosed(row, turn);
  const holdsWords = gone && row.gone === 'words';
  // With no turn of its own it still takes words: a sentence under way is finished here and moved, not cut off.
  const takesWords = holdsWords || (gone && turn === null);
  const moves = useAsItStood(leaving, takesWords ? movesOf(row) : NO_ROWS, sameRows);
  const leftCommand = answers.folder === 'free' ? answers.leftCommand ?? null : null;
  const where = useScreenWords(leftCommand?.screen ?? null);

  // A sent answer leaves the field to the turn: the keys go back to the queue.
  useEffect(() => {
    if (underWay && fieldRef.current && fieldRef.current === document.activeElement) onLeaveField();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the start of a turn moves anything
  }, [underWay]);

  const { asked, why } = askedAndWhy(row.statement);
  const words = underWay && turn ? turn.typed : draft;
  const struck = words.trim() !== '' ? t('answer.lineGoes') : null;
  const passage = turn?.phase === 'settled' && stage !== 'keptOpen' ? turn.passage : null;
  const stamp = passage?.stamp ?? null;
  const day = stamp === null ? null : t('settled.on', { date: settledDay(format, stamp) });
  const marks = useMemo<DocumentAnswerMarks>(
    () => ({ question: answered || gone ? null : { statement: row.statement, struck }, settled: stamp !== null && day !== null ? new Map([[stamp, day]]) : undefined }),
    [answered, day, gone, row.statement, stamp, struck],
  );
  const item = (children: ReactNode, hasDocument = true) => (
    <StageItem
      isDocument
      testId="for-you-sheet"
      scrollKey={leaving ? null : `for-you:item:${forYouRowKey(row)}`}
      behind={hasDocument ? <DocumentBehind slug={row.slug} name={conceptNameOf(row)} label={t('about.document')} section={answerSectionOf(row.document, turn?.passage ?? null)} answers={marks} /> : null}
    >
      <StageHead kind="question" isAnswered={answered} name={t(gone ? 'asked' : 'asks', { name: conceptNameOf(row) })} />
      <StageAsk testId="for-you-quote" quiet={answered}>{asked}</StageAsk>
      {why && !answered ? <p data-testid="for-you-why" className={cn('mt-2 break-keep text-body-lg leading-body-lg [overflow-wrap:anywhere]', SECONDARY)}>{why}</p> : null}
      {children}
    </StageItem>
  );

  // What cannot be read here cannot be answered here.
  if (row.document === null && turn === null && !gone) {
    return item(
      <>
        <p data-testid="for-you-unread" className={cn('mt-3 break-keep text-body leading-body', TERTIARY)}>{t('kept.unread')}</p>
        <div className={FOOT}>
          <Button variant="primary" size="md" className="flex-none" data-testid="for-you-action" onClick={() => answers.onOpenDocument(row)}>{t('action.document')}</Button>
          {onNext === null ? null : <NextItem onNext={onNext} />}
        </div>
      </>,
      false,
    );
  }

  const canSend = !gone && !underWay && answers.agent !== null && answers.folder === 'free' && !answers.leftCommand && draft.trim() !== '';
  const refused = answers.refusedOf?.(row) ?? null;
  let sendSays: string | null = null;
  if (answers.folder !== 'free') sendSays = t(`blocked.${answers.folder}`);
  else if (leftCommand) sendSays = t(`blocked.${leftCommand.work}`, where);
  else if (refused) sendSays = t(`blocked.${refused}`, where);
  else if (answers.agent !== null) sendSays = t('answer.does', { agent: answers.agent, line: row.line ?? 0 });

  const openConversation = answers.conversationDoorOf(row);
  const conversation = turn && openConversation ? <ConversationLink onOpen={openConversation} /> : null;
  const next = onNext === null ? null : <NextItem onNext={onNext} />;
  const done = last && isResultHeld(row, turn) ? (
    <button type="button" data-testid="for-you-done" aria-keyshortcuts="J" disabled={turn !== null && !canLetGo(turn)} className={ACT_LINK} onClick={onDone ?? undefined}>{t('turn.done')}</button>
  ) : null;
  const wayOn = conversation || done || next ? <span className="ml-auto flex flex-none items-center gap-4">{conversation}{done}{next}</span> : null;
  const actions: AgentActions = {
    onCancel: () => turn && answers.onCancel(turn),
    onStop: () => turn && answers.onStop(turn),
    onUndo: () => turn && answers.onUndo(turn),
    onSeeRequest: turn ? onSeeRequest(turn) : null,
  };
  const result = turn === null || stage === 'planned' ? null : <TurnCaption row={row} stage={stage} turn={turn} swap={swap} />;

  if (answered && turn) {
    return item(
      <>
        <div data-testid="for-you-agent" className={cn('mt-3.5 grid gap-1 rounded-card bg-[color:var(--color-overlay-2)] px-4 py-3', swap)}>
          {result}
          <TurnFound row={row} stage={stage} turn={turn} />
        </div>
        <div className={FOOT}>
          <AgentActs row={row} stage={stage} turn={turn} folder={answers.folder} {...actions} />
          {stage === 'written' ? <Says>{t('turn.leaves')}{turn.undo === 'none' || typeof turn.undo === 'object' ? null : ` ${t(last ? 'turn.undoUntilDone' : 'turn.undoHere')}`}</Says> : null}
          {wayOn}
        </div>
      </>,
    );
  }

  let foot: ReactNode;
  if (gone) {
    foot = (
      <>
        {holdsWords ? (
          // Keyed apart from Record, so a focused Record never turns into Discard under the next Enter; a double
          // click's second press must not reach the words of the item that takes this one's place.
          <Button key="discard" variant="outline" size="md" className="flex-none" data-testid="for-you-discard" onClick={firstPress(onDiscard)}>
            {t('answer.discard')}
          </Button>
        ) : null}
        <Says id={`${id}-send`} live>
          {/* Without its document nothing says what became of the question. */}
          {t(row.setAside ? 'answer.questionSetAside' : row.document === null ? 'answer.questionClosed' : 'answer.questionChanged')}
          {holdsWords ? ` ${t('answer.wordsStay', { canMove: moves.length > 0 ? 'yes' : 'no' })}` : null}
        </Says>
        {wayOn}
      </>
    );
  } else if (underWay && turn) {
    foot = (
      <>
        <div className="min-w-0 flex-1">
          {result}
          <LastStep steps={turn.steps} testId="for-you-step" />
        </div>
        <AgentActs row={row} stage={stage} turn={turn} folder={answers.folder} {...actions} />
        {wayOn}
      </>
    );
  } else if (answers.agent === null && !answers.checking) {
    foot = (
      <>
        <Button variant="primary" size="md" className="flex-none" data-testid="for-you-connect" onClick={answers.onConnect}>{t('connectAgent')}</Button>
        <Button variant="outline" size="md" className="flex-none" data-testid="for-you-answer-in-document" onClick={() => answers.onOpenDocument(row)}>{t('action.answerInDocument')}</Button>
        <CopyAnswer text={draft} />
        {wayOn}
        <Says under>{t('blocked.noAgent')}</Says>
      </>
    );
  } else {
    const sendKey = answerSendKey();
    foot = (
      <>
        <Button key="record" variant="primary" size="md" className={KEYED} data-testid="for-you-record" title={t('answer.mark', { stamp: `(a person's answer, ${todayStamp()})` })} aria-keyshortcuts={sendKey.aria} aria-describedby={`${id}-send`} disabled={!canSend} onClick={() => answers.onSend(row)}>
          {tAnswer('answerAction')}
          <KeyMark>{sendKey.mark}</KeyMark>
        </Button>
        {leftCommand ? (
          <Button variant="outline" size="md" className="flex-none" data-testid="for-you-stop-command" onClick={leftCommand.stop}>{tCard('stop')}</Button>
        ) : null}
        <Says id={`${id}-send`} live>
          {sendSays}
          {leftCommand ? <LeftCommands commands={leftCommand.commands} className="mt-1" /> : null}
        </Says>
        {wayOn}
      </>
    );
  }

  return item(
    <>
      {!underWay && result && turn ? (
        <div data-testid="for-you-agent" className={cn('mt-3.5 grid gap-2.5 rounded-card bg-[color:var(--color-overlay-2)] px-4 py-3', swap)}>
          {result}
          <TurnFound row={row} stage={stage} turn={turn} />
          <AgentActs row={row} stage={stage} turn={turn} folder={answers.folder} {...actions} />
        </div>
      ) : null}
      {gone || holdsReadersScript(row.statement, locale) ? null : <p data-testid="for-you-as-written" className={cn('mt-3 break-keep text-body leading-body', TERTIARY)}>{t('answer.asWritten')}</p>}
      <div data-testid="for-you-person" className="mt-2.5">
        <AnswerField
          ref={fieldRef}
          value={words}
          onChange={(text) => answers.onDraft(row, text)}
          onSend={() => answers.onSend(row)}
          onLeave={onLeaveField}
          canSend={canSend}
          onEnter={() => answers.onEnterField(row)}
          disabled={underWay || (gone && !takesWords)}
          label={tAnswer('answerLabel')}
          placeholder={stage === 'keptOpen' ? t('answer.again') : tAnswer('answerPlaceholder')}
          size="page"
          describedBy={`${id}-send`}
        />
        <div className={FOOT}>{foot}</div>
      </div>
      {moves.length > 0 ? <MoveAnswer to={moves} onMove={onMove} empty={!holdsWords} /> : null}
    </>,
  );
}

/** Opens the item after this one. */
export function NextItem({ onNext }: { onNext: () => void }) {
  const t = useTranslations('forYou');
  return <button type="button" data-testid="for-you-next" aria-keyshortcuts="J" className={ACT_LINK} onClick={onNext}>{t('turn.next')}</button>;
}

/** Takes the typed answer along while no agent can write it. */
function CopyAnswer({ text }: { text: string }) {
  const t = useTranslations('forYou.answer');
  const { state, copy } = useCopyFeedback();
  return (
    <Button variant="outline" size="md" className="flex-none" data-testid="for-you-copy" disabled={text.trim() === ''} onClick={() => void copy(text)}>
      <span role="status">{t(state === 'copied' ? 'copied' : state === 'failed' ? 'copyFailed' : 'copy')}</span>
    </Button>
  );
}

/** `live` speaks a line that changes under the person's hand; `under` sets it below its buttons. */
export function Says({ id, live = false, under = false, children }: { id?: string; live?: boolean; under?: boolean; children: ReactNode }) {
  return <p id={id} role={live ? 'status' : undefined} className={cn('min-w-0 break-keep text-body leading-body', under ? 'basis-full' : 'flex-1 basis-56', TERTIARY)}>{children}</p>;
}
