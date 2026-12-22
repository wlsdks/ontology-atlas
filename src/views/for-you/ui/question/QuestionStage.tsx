import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { ANSWER_SEND_KEY, AnswerField } from '@/features/question-answer';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import type { AnswerSendResult, AnswerTurn, FolderAgents } from '@/widgets/acp-chat-panel';

import { addedWords, answerStageOf, canLetGo, isPaired, isQuestionClosed, isQuestionGone, isResultHeld, isUnderWay, questionStandingOf } from '../../model/answer-turn';
import { conceptNameOf, opensAsSheet, type ForYouQuestionRow } from '../../model/for-you-row';
import { documentSays, DocumentSections } from '../DocumentText';
import { conceptLineOf } from '../ForYouQueue';
import { KEYED, KeyMark, PaneScroll, PRIMARY, QUIET_BUTTON, SECONDARY, STAGE_CENTRE, StageCard, TERTIARY } from '../stage-parts';
import { AgentActs, AgentBody, AgentCaption, HalfCaption, type AgentActions } from './AgentHalf';
import { DocumentHead } from './DocumentHead';
import { MoveAnswer } from './MoveAnswer';

/** Why a press sent nothing while the question still stands. */
export type SendRefusal = Exclude<AnswerSendResult, 'sent' | 'gone'>;

/** Everything the page needs to answer a question from its own item. */
export interface ForYouAnswers {
  /** The agent that writes the answer; `null` when none is connected. */
  agent: string | null;
  /** Atlas is still looking for an agent, so it offers neither sending nor connecting one. */
  checking?: boolean;
  /** What Atlas's agents do in this folder: an answer goes only while they are `free`. */
  folder: FolderAgents;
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
  /** The pane holds the two halves side by side. */
  wide: boolean;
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

const ACTS = 'flex min-h-8 items-center self-start gap-4 text-body leading-body';
const RULE = 'border-t border-[color:var(--color-border-strong)] pt-2';
/** Halves share three rows: captions, bodies, actions, each level with the other's. */
const HALF = 'row-span-3 grid min-w-0 grid-rows-subgrid';
/**
 * The bodies' row keeps one height and the actions' row holds two lines, whatever is typed and through
 * every stage: a planned line that wraps, or a turn that starts, must not move the document under the
 * reader's eyes. What is longer scrolls inside its half.
 */
const HALVES = 'grid grid-cols-2 grid-rows-[auto_9.5rem_minmax(3.375rem,auto)]';
/** Over the document the agent's half holds room for a planned answer of three lines, for the same reason. */
const OVER_FLOOR = 'min-h-43';

/**
 * A question and where it is answered: the question, the answer and the agent's half stay in view
 * while the document scrolls. In a narrow pane or a card the agent's half goes over the document
 * instead, until the answer is written and the two are one pair.
 */
export function QuestionStage({ row, answers, wide, onLeaveField, onNext, onDone, onDiscard, movesOf, onMove, leaving = false, onSeeRequest }: QuestionStageProps) {
  const t = useTranslations('forYou');
  const tAnswer = useTranslations('unknowns');
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const turn = useAsItStood(leaving, answers.turnOf(row));
  const last = useAsItStood(leaving, onNext === null);
  const stage = answerStageOf(turn);
  const underWay = isUnderWay(turn);
  const draft = useAsItStood(leaving, answers.draftOf(row));
  // Once the cursor has been in the field the form stays: another one would draw a new field, and the
  // next keys would fall on the page, which reads them as its own.
  const [entered, setEntered] = useState(false);
  const [sheet, setSheet] = useState(() => opensAsSheet(row));
  if (!entered && sheet !== opensAsSheet(row)) setSheet(opensAsSheet(row));
  const beside = sheet && wide;
  const paired = turn !== null && isPaired(stage);
  const bodyKey = stage === 'asking' ? 'writing' : stage;
  const swap = useSwapped(bodyKey);
  const gone = isQuestionClosed(row, turn);
  const holdsWords = gone && row.gone === 'words';
  // With no turn of its own it still takes words: a sentence under way is finished here and moved, not cut off.
  const takesWords = holdsWords || (gone && turn === null);
  const moves = useAsItStood(leaving, takesWords ? movesOf(row) : NO_ROWS, sameRows);

  // A sent answer leaves the field to the turn: the keys go back to the queue, and the steps come into view.
  useEffect(() => {
    if (!underWay) return;
    rootRef.current?.querySelector('[data-pane-scroll]')?.scrollTo?.({ top: 0 });
    if (fieldRef.current && fieldRef.current === document.activeElement) onLeaveField();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the start of a turn moves anything
  }, [underWay]);

  const head = (
    // The concept's name stands over its definition; without one the head carries it.
    <DocumentHead row={row} detail={row.document?.definition ? row.domain : conceptLineOf(row)} standing={questionStandingOf(row, turn)} />
  );
  const question = (
    <h2
      data-testid="for-you-quote"
      className={cn('text-balance break-keep text-hero leading-hero-lg font-[var(--font-weight-signature)] transition-colors duration-[var(--motion-fast)] [overflow-wrap:anywhere]', isQuestionGone(stage) ? SECONDARY : PRIMARY)}
    >
      {row.statement}
    </h2>
  );

  // What cannot be read here cannot be answered here.
  if (row.document === null && turn === null && !gone) {
    return (
      <StageCard
        head={head}
        foot={
          <Button variant="primary" size="sm" className={KEYED} data-testid="for-you-action" onClick={() => answers.onOpenDocument(row)}>
            {t('action.document')}
            <KeyMark>↵</KeyMark>
          </Button>
        }
      >
        {question}
      </StageCard>
    );
  }

  const canSend = !gone && !underWay && answers.agent !== null && answers.folder === 'free' && draft.trim() !== '';
  const field = (
    <AnswerField
      ref={fieldRef}
      value={underWay && turn ? turn.typed : draft}
      onChange={(text) => answers.onDraft(row, text)}
      onSend={() => answers.onSend(row)}
      onLeave={onLeaveField}
      canSend={canSend}
      onEnter={() => {
        setEntered(true);
        answers.onEnterField(row);
      }}
      disabled={underWay || (gone && !takesWords)}
      label={tAnswer('answerLabel')}
      placeholder={stage === 'keptOpen' ? t('answer.again') : tAnswer('answerPlaceholder')}
      size="page"
      describedBy={gone ? `${id}-send` : `${id}-agent`}
    />
  );
  const refused = answers.refusedOf?.(row) ?? null;
  let sendSays: string | null = null;
  if (answers.folder !== 'free') sendSays = t(`blocked.${answers.folder}`);
  else if (refused) sendSays = t(`blocked.${refused}`);
  else if (answers.agent !== null) sendSays = t('answer.does', { agent: answers.agent });
  const goOn = (does: 'next' | 'done', press: (() => void) | null, disabled = false) => (
    <Button variant="outline" size="sm" className={cn(KEYED, QUIET_BUTTON)} data-testid={`for-you-${does}`} disabled={disabled} onClick={press ?? undefined}>
      {t(`turn.${does}`)}
      <KeyMark>J</KeyMark>
    </Button>
  );
  const done = last && isResultHeld(row, turn) ? goOn('done', onDone, turn !== null && !canLetGo(turn)) : null;
  let personActs: ReactNode;
  if (paired) {
    personActs = (
      <>
        {last ? done : goOn('next', onNext)}
        {stage === 'written' ? <Says>{t('turn.leaves')}{turn.undo === 'none' ? null : ` ${t(last ? 'turn.undoUntilDone' : 'turn.undoHere')}`}</Says> : null}
      </>
    );
  } else if (gone) {
    personActs = (
      <>
        {holdsWords ? (
          // Keyed apart from Record, so a focused Record never turns into Discard under the next Enter; a double
          // click's second press must not reach the words of the item that takes this one's place.
          <Button key="discard" variant="outline" size="sm" className={QUIET_BUTTON} data-testid="for-you-discard" onClick={(event) => { if (event.detail <= 1) onDiscard(); }}>
            {t('answer.discard')}
          </Button>
        ) : done}
        <Says id={`${id}-send`} live>
          {/* Without its document nothing says what became of the question. */}
          {t(row.setAside ? 'answer.questionSetAside' : row.document === null ? 'answer.questionClosed' : 'answer.questionChanged')}
          {holdsWords ? ` ${t('answer.wordsStay', { canMove: moves.length > 0 ? 'yes' : 'no' })}` : null}
        </Says>
      </>
    );
  } else if (underWay) {
    personActs = stage === 'asking' ? null : <Says>{t('turn.meanwhile')}</Says>;
  } else if (answers.agent === null && !answers.checking) {
    personActs = (
      <>
        <Button variant="primary" size="sm" className="flex-none" data-testid="for-you-connect" onClick={answers.onConnect}>{t('connectAgent')}</Button>
        <Says>{t('blocked.noAgent')}</Says>
      </>
    );
  } else {
    personActs = (
      <>
        <Button key="record" variant="primary" size="sm" className={KEYED} data-testid="for-you-record" aria-keyshortcuts={ANSWER_SEND_KEY.aria} aria-describedby={`${id}-send`} disabled={!canSend} onClick={() => answers.onSend(row)}>
          {tAnswer('answerAction')}
          <KeyMark>{ANSWER_SEND_KEY.mark}</KeyMark>
        </Button>
        {done}
        <Says id={`${id}-send`} live>{sendSays}</Says>
      </>
    );
  }

  const actions: AgentActions = {
    onCancel: () => turn && answers.onCancel(turn),
    onStop: () => turn && answers.onStop(turn),
    onUndo: () => turn && answers.onUndo(turn),
    onSeeRequest: turn ? onSeeRequest(turn) : null,
    onOpenDocument: () => answers.onOpenDocument(row),
    onOpenConversation: answers.conversationDoorOf(row),
  };
  const agentCaption = <AgentCaption row={row} stage={stage} turn={turn} swap={swap} />;
  const agentBody = <div key={`body-${bodyKey}`} id={`${id}-agent`} className={swap}><AgentBody row={row} stage={stage} turn={turn} answer={draft} /></div>;
  const agentActs = (className: string) => <AgentActs key={`acts-${bodyKey}`} row={row} stage={stage} turn={turn} folder={answers.folder} {...actions} className={cn(className, swap)} />;
  const movesBeside = beside && turn === null;
  const moveList = moves.length > 0 ? <MoveAnswer to={moves} onMove={onMove} beside={movesBeside} empty={!holdsWords} /> : null;
  const typed = turn ? <p data-testid="for-you-own" className={cn('whitespace-pre-wrap break-keep text-body-lg leading-body-lg [overflow-wrap:anywhere]', SECONDARY)}>{turn.typed}</p> : null;

  let answerBand: ReactNode;
  if (beside) {
    answerBand = (
      <div className={cn(HALVES, 'gap-x-[var(--for-you-halves)] [--for-you-halves:2.5rem] @min-[1421px]/for-you:[--for-you-halves:3.5rem] @min-[2000px]/for-you:grid-cols-[33rem_minmax(0,1fr)_minmax(0,1fr)]')}>
        <div data-testid="for-you-person" className={HALF}>
          <HalfCaption className="mb-2">{paired ? t('answer.yours') : tAnswer('answerLabel')}</HalfCaption>
          {paired ? (
            // One line runs over both halves and the space between them.
            <div className={cn(RULE, 'relative flex min-h-0 flex-col before:absolute before:-top-px before:left-full before:w-[var(--for-you-halves)] before:border-t before:border-[color:var(--color-border-strong)]', swap)}>
              <PaneScroll focusable>{typed}</PaneScroll>
            </div>
          ) : (
            <div className="flex min-h-0 flex-col">{field}</div>
          )}
          <div className={cn(ACTS, 'mt-3.5')}>{personActs}</div>
        </div>
        {gone && turn === null ? (moveList ? <div className={HALF}>{moveList}</div> : null) : (
          <div data-testid="for-you-agent" className={HALF}>
            {agentCaption}
            <div className={cn(RULE, 'flex min-h-0 flex-col')}><PaneScroll focusable>{agentBody}</PaneScroll></div>
            {agentActs('mt-3.5 self-start')}
          </div>
        )}
      </div>
    );
  } else if (paired) {
    answerBand = (
      <div data-testid="for-you-agent">
        {agentCaption}
        <div className={RULE}><PaneScroll focusable className={stage === 'written' ? 'max-h-32' : 'max-h-48'}>{agentBody}</PaneScroll></div>
        <HalfCaption className="mt-3 mb-0.5">{t('answer.yours')}</HalfCaption>
        <PaneScroll focusable className="max-h-24">{typed}</PaneScroll>
        {agentActs('mt-3')}
        <div className={cn(ACTS, 'mt-2')}>{personActs}</div>
      </div>
    );
  } else {
    answerBand = (
      <div data-testid="for-you-person">
        <HalfCaption className="mb-2">{tAnswer('answerLabel')}</HalfCaption>
        <div className="flex flex-col">{field}</div>
        <div className={cn(ACTS, 'mt-3.5')}>{personActs}</div>
      </div>
    );
  }

  const added = turn?.passage && turn.phase === 'settled' ? { text: addedWords(turn.passage.text, row.asSent?.document ?? null, row.statement), stamp: turn.passage.stamp } : null;
  const says = documentSays(row.document) ? row.document : null;
  const agentOver = !beside && !paired && !(gone && turn === null);
  const movesOver = moveList !== null && !movesBeside;
  const pad = sheet ? 'px-[var(--for-you-pad)]' : 'px-6 @min-[1101px]/for-you:px-8';
  const body = (
    <>
      <div className={cn('flex-none pt-4.5', pad)}>
        {head}
        <div className="mt-5">{question}</div>
        <div className="mt-5 border-b border-[color:var(--color-divider)] pb-5">{answerBand}</div>
      </div>
      {agentOver || says || movesOver ? (
        <PaneScroll focusable className={cn('flex-1 pt-6', sheet ? 'pb-8' : 'flex-[0_1_auto] pb-7', pad)}>
          {movesOver ? <div className={agentOver || says ? 'mb-7' : undefined}>{moveList}</div> : null}
          {agentOver ? (
            <div data-testid="for-you-agent" className={says ? 'mb-7' : undefined}>
              {agentCaption}
              <div className={cn(OVER_FLOOR, 'pt-1')}>{agentBody}</div>
              {agentActs('mt-2.5')}
            </div>
          ) : null}
          {says ? <DocumentSections document={says} name={conceptNameOf(row)} spread={sheet} added={added} /> : null}
        </PaneScroll>
      ) : null}
    </>
  );
  if (sheet) return <div ref={rootRef} data-testid="for-you-sheet" className="flex min-h-0 flex-1 flex-col">{body}</div>;
  return (
    <div className={cn(STAGE_CENTRE, 'min-h-0 flex-1 px-6 py-4 @min-[1101px]/for-you:px-[var(--for-you-pad)] @min-[1101px]/for-you:py-6')}>
      <div ref={rootRef} data-testid="for-you-card" className="flex min-h-0 w-full flex-[0_1_auto] flex-col overflow-hidden rounded-panel bg-[color:var(--color-overlay-2)] @min-[1101px]/for-you:max-w-[47.5rem]">
        {body}
      </div>
    </div>
  );
}

/** `live` speaks a line that changes under the person's hand. */
function Says({ id, live = false, children }: { id?: string; live?: boolean; children: ReactNode }) {
  return <p id={id} role={live ? 'status' : undefined} className={cn('min-w-0 break-keep', TERTIARY)}>{children}</p>;
}
