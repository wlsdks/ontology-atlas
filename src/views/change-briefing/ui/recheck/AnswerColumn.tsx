import { useRef, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { Check, X } from 'lucide-react';
import type { ProposedEdit } from '@/features/library-rounds';
import { useOpenFolderRoot } from '@/features/vault-ontology';
import { cn } from '@/shared/lib/cn';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { isForWantOfName, MARKS_BRANCH } from '@/shared/lib/git/use-git-hold-sentence';
import type { CitedCode } from '@/shared/contract/document-recheck';
import { Button } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';
import { RowDisclosure } from '@/shared/ui/controls/row-disclosure';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import type { RecheckRow } from '../../model/recheck';
import { canMarkChecked, canMarkStillTrue, rowKey, rowScope } from '../../model/recheck-triage';
import { isTyped, ownWordsFor, ownWordsKey, type OwnWordsDraft } from '../../model/own-words';
import { editsOf, type Heap, type Question } from '../../model/review-queue';
import { useShownTurn } from '@/widgets/agent-talk-panel';
import { forgetCorrection, isStanding, useCorrectionOf, useRunningCorrections } from '../../model/use-corrections';
import type { RecheckBoard } from '../../model/use-recheck-board';
import { AcceptCorrection, OwnWords } from './agent/ProposedCorrection';
import { ANSWER_NOTE } from './answer-note';
import { awaitsMerge } from './asks-now';
import { ANSWERS_FOOT } from './code-question-layout';
import { Correction } from './Correction';
import { HoldNote, UncommittedNote } from './HoldNote';
import { NameForAnswer } from './NameForAnswer';
import { PressReceipts, receiptsOf } from './PressReceipts';
import { checkedDay } from './recheck-copy';

const WIDE = 'w-full gap-2';
const SENTENCE = 'col-span-2 flex min-h-10 items-center text-body text-[color:var(--color-text-secondary)] [word-break:keep-all] @max-[36rem]/pane:col-span-1';
const isFileGone = (row: RecheckRow) => row.reason === 'stale' && row.pathGone === true;

/** The answers at the foot of a question about code, in one place at every width, or inside a document's text. */
const LAYOUT = {
  foot: {
    whole: ANSWERS_FOOT,
    slots: 'grid flex-none grid-cols-[minmax(0,18.75rem)_minmax(0,18.75rem)_minmax(0,1fr)] items-start gap-x-4 @max-[60rem]/code:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]',
    /** Reaches out by the width of a focus ring, which the disclosure's edge would cut. */
    opened: '-mx-1 min-h-0 overflow-y-auto px-1 [&_.ai-row-disclosure]:-mx-1 [&_.ai-row-disclosure]:px-1 [&_.ai-row-disclosure-body]:pt-1 [&_.ai-row-disclosure-body]:pb-3.5',
  },
  text: {
    whole: 'mt-4',
    slots: 'grid grid-cols-2 items-start gap-x-4 gap-y-3.5 @max-[36rem]/pane:grid-cols-1',
    opened: '-mx-1 px-1 [&_.ai-row-disclosure]:-mx-1 [&_.ai-row-disclosure]:px-1 [&_.ai-row-disclosure-body]:pt-3.5 [&_.ai-row-disclosure-body]:pb-1',
  },
} as const;

/** Under the way to the next question, on the line of the notes; on a line of its own where that column is narrow. */
const TIDIED = '@min-[60rem]/code:col-start-3 @min-[60rem]/code:row-start-1 @min-[60rem]/code:self-end @min-[60rem]/code:justify-self-end @max-[60rem]/code:col-span-full @max-[60rem]/code:justify-self-start @max-[60rem]/code:mt-1.5';

/** Beside a proposed correction: accept it, keep the text, write it oneself, and the way on. */
const FOUR_SLOTS = 'grid-cols-[repeat(3,minmax(0,16rem))_minmax(0,1fr)] gap-y-3.5 @max-[60rem]/code:grid-cols-2';
const TO_NEXT = 'h-10 justify-self-end @min-[60rem]/code:-col-start-2 @min-[60rem]/code:row-start-1 @max-[60rem]/code:col-span-full';

/** The two answers to one question, each with what it does under it, and what an answer opens. */
export function AnswerColumn({ question, heap, board, code, isReading, onSkip, onUndone, isInText = false }: {
  question: Question;
  heap: Heap;
  board: RecheckBoard;
  code: CitedCode | null;
  isReading: boolean;
  /** `null` when no other question waits. */
  onSkip: (() => void) | null;
  /** An answer to the question `key` is taken back. */
  onUndone: (key: string) => void;
  /** Inside a document's text, where what an answer opens follows the answers. */
  isInText?: boolean;
}) {
  const { key, row } = question;
  const edits = editsOf(question);
  const hasEdits = edits.length > 0;
  const t = useTranslations('changeBriefing.review');
  const recheck = useTranslations('changeBriefing.recheck');
  const rootPath = useOpenFolderRoot();
  const intent = useFocusIntent();
  const { turn, isBegun, isRunning } = useCorrectionOf(rootPath, row.docSlug);
  useShownTurn(turn);
  /** What the person last pressed; until then words typed before, or a correction on its way, open the field. */
  const [wrong, setWrong] = useState<{ key: string; isOpen: boolean } | null>(null);
  /** The question whose answer waits for a name. */
  const [naming, setNaming] = useState<string | null>(null);
  /** The words last pressed for a question, `null` for its mark alone: what a name given later goes on with. */
  const [pressed, setPressed] = useState<{ scope: string; words: readonly ProposedEdit[] | null } | null>(null);
  const [draft, setDraft] = useArrivalMemory<OwnWordsDraft | null>(ownWordsKey(rootPath, row.docSlug), null, isTyped);
  const wrongButton = useRef<HTMLButtonElement>(null);
  const rightButton = useRef<HTMLButtonElement>(null);
  const layout = LAYOUT[isInText ? 'text' : 'foot'];
  const scope = rowScope(row);
  const isMark = canMarkStillTrue(row);
  const isHeldOpen = turn !== null && isStanding(turn);
  const isWaitingForMerge = isMark && awaitsMerge(board, row);
  const isWrong = board.canWrite && row.docSlug !== null && !isWaitingForMerge && (isHeldOpen || (wrong?.key === key ? wrong.isOpen : isBegun || isTyped(draft)));
  const own = isTyped(draft) ? draft : hasEdits ? ownWordsFor(edits) : null;
  /** The fields hold what is sent, so no other answer stands beside them. */
  const isWritingOwn = isWrong && !isHeldOpen && own !== null;
  const wantsName = isMark && rootPath !== null && isForWantOfName(board.hold);
  const isNaming = board.canWrite && wantsName && (naming === rowKey(row) || board.notices[scope]?.kind === 'held');
  // It waits without being disabled, so the keyboard stays on it from one question to the next.
  const waits = !board.steady || isReading || isRunning || (isMark && board.awaiting.has(rowKey(row)));
  const place = { groupKey: heap.name, tier: heap.name === 'tidy' ? 'tidy' as const : 'first' as const, title: '', meta: '' };
  const answer = () => {
    if (waits) return;
    if (isMark) board.settle(scope, [row], place);
    else board.check(row, isFileGone(row) ? recheck('checkedGone') : undefined);
  };
  const give = (words: readonly ProposedEdit[] | null) => {
    if (words === null) answer();
    else if (!waits) board.correct(row, words, place);
  };
  /** The document takes a change now: nothing of the person's waits in it, and Git can commit once it has a name. */
  const takesChange = (board.hold === null || wantsName) && !board.uncommitted.has(row.docSlug ?? '');
  const press = (words: readonly ProposedEdit[] | null) => {
    setPressed({ scope, words });
    if (!wantsName) return give(words);
    if (!isWritingOwn) setWrong({ key, isOpen: false });
    setNaming(rowKey(row));
  };
  const openWrong = (isOpen: boolean) => {
    // Words typed over sentences the agent no longer names have no place in the document.
    if (isOpen && draft !== null && hasEdits && draft.edits.some(({ passage }) => !edits.some((edit) => edit.passage === passage))) setDraft(null);
    // Closed, it lets go of a turn that came to nothing; the words stay for the next press.
    if (!isOpen) forgetCorrection(rootPath, row.docSlug!);
    setNaming(null);
    setWrong({ key, isOpen });
  };
  const leaveWrong = () => {
    if (isHeldOpen) return;
    openWrong(false);
    intent.focus(wrongButton, { preventScroll: true });
  };
  const cancelNaming = () => {
    setNaming(null);
    intent.focus(rightButton, { preventScroll: true });
  };

  // Beside the default branch the file on disk stays as it is until the merge.
  const noteOf = (note: 'acceptNote' | 'ownNote') => (board.aside === null ? t(`correction.${note}`) : t('correction.asideNote', { branch: board.aside.branch }));
  const receipts = receiptsOf(board, scope);
  const opened = <div data-testid="review-opened" className={layout.opened}>
    <RowDisclosure key={`fix:${key}`} id={`review-fix:${key}`} open={isWrong}>
      {row.docSlug === null ? null : own !== null && !isHeldOpen ? <OwnWords key={key} draft={own} note={noteOf('ownNote')} onClose={leaveWrong} onDraft={setDraft} isBusy={board.busy.has(scope)} isWaiting={waits && !wantsName} onSave={press} />
        : <Correction row={row} docSlug={row.docSlug} code={code} mustCommit={isMark && board.uncommitted.has(row.docSlug)} onLeave={leaveWrong} />}
    </RowDisclosure>
    <RowDisclosure key={`name:${key}`} id={`review-name:${key}`} open={isNaming}>
      {rootPath === null ? null : <NameForAnswer key={scope} vaultPath={rootPath} onNamed={() => give(pressed?.scope === scope ? pressed.words : null)} onCancel={cancelNaming} />}
    </RowDisclosure>
    <RowDisclosure id="review-receipts" open={receipts !== null && (!isWrong || receipts.notices.length > 0)}>
      <PressReceipts board={board} onUndone={onUndone} askedAbove={scope} />
    </RowDisclosure>
  </div>;
  const skip = onSkip === null ? null : <button type="button" data-testid="review-skip" onClick={onSkip} className={controlClass({ shape: 'link', size: 'lg', tone: 'secondary', hoverInk: 'strong', className: cn('whitespace-nowrap', !isInText && (hasEdits ? TO_NEXT : 'col-start-3 row-start-1 h-10 justify-self-end')) })}>
    {t('next')}
  </button>;
  const tidied = <AllTidied heap={heap} board={board} rootPath={rootPath} place={place} className={isInText ? undefined : TIDIED} />;
  const slots = <div className={cn(layout.slots, hasEdits && FOUR_SLOTS)}>
    {!board.canWrite ? <p data-testid="review-read-only" className={SENTENCE}>{t('exampleReadOnly')}</p>
      : isWritingOwn ? null : isWaitingForMerge ? <p data-testid="review-awaits-merge" className={SENTENCE}>{recheck('aside.awaitsMerge', { branch: MARKS_BRANCH })}</p> : <>
      {hasEdits && takesChange ? <AcceptCorrection edits={edits} note={noteOf('acceptNote')} isBusy={board.busy.has(scope)} isWaiting={waits && !wantsName} onAccept={() => press(edits)} /> : null}
      <StillRight ref={rightButton} says={hasEdits ? t('correction.keep') : undefined} row={row} board={board} isWaiting={waits} isNaming={isNaming} wantsName={wantsName} onPress={() => press(null)} />
      {row.docSlug === null ? null : <div className="min-w-0">
        <Button ref={wrongButton} variant="outline" size="md" data-testid="review-wrong" aria-expanded={isWrong} disabled={isHeldOpen} aria-label={hasEdits ? undefined : t('noLabel', { concept: row.name })} className={cn(WIDE, isWrong && 'border-[color:var(--color-text-primary)]')} onClick={() => openWrong(!isWrong)}>
          {hasEdits ? t('correction.own') : <><X size={ICON_SIZE.md} aria-hidden />{t('no')}</>}
        </Button>
        <p className={ANSWER_NOTE}>{hasEdits ? noteOf('ownNote') : t('noNote')}</p>
      </div>}
    </>}
    {isInText ? null : <>{skip}{tidied}</>}
  </div>;
  return <div data-testid="review-answers" className={layout.whole}>
    {isInText ? <>{slots}{opened}<div className="mt-3.5 flex flex-wrap gap-x-6 gap-y-2 empty:hidden">{skip}{tidied}</div></> : <>{opened}{slots}</>}
  </div>;
}

/** Still right, or what stands in its place while it cannot be given. */
function StillRight({ ref, says: ownWords, row, board, isWaiting, isNaming, wantsName, onPress }: {
  ref: React.Ref<HTMLButtonElement>;
  /** In place of the usual answer. */
  says?: string;
  row: RecheckRow;
  board: RecheckBoard;
  isWaiting: boolean;
  isNaming: boolean;
  /** Only a name for the commit is missing, which the press asks for. */
  wantsName: boolean;
  onPress: () => void;
}) {
  const t = useTranslations('changeBriefing.review');
  const recheck = useTranslations('changeBriefing.recheck');
  const saving = useTranslations('settings.projectForm.actions')('saving');
  const locale = useLocale();
  if (row.checkedOn !== undefined) {
    const uncheck = board.uncheckOf(row);
    return <div data-testid="recheck-checked" className="flex items-start justify-between gap-3 text-label text-[color:var(--color-text-secondary)]">
      <p className="[word-break:keep-all]">{recheck('checkedGoneOn', { date: checkedDay(locale, row.checkedOn) })}</p>
      {uncheck ? <button type="button" disabled={board.checking} onClick={uncheck} className={controlClass({ shape: 'link', size: 'sm', tone: 'strong', className: 'flex-none' })}>{recheck('undo')}</button> : null}
    </div>;
  }
  const isMark = canMarkStillTrue(row);
  if (!isMark && !canMarkChecked(row)) return null;
  if (isMark && board.hold === null && board.uncommitted.has(row.docSlug!)) return <UncommittedNote docSlug={row.docSlug!} concept={row.name} />;
  if (isMark && board.hold !== null && !wantsName) return <HoldNote hold={board.hold} docSlug={row.docSlug!} concept={row.name} />;
  const isGone = isFileGone(row);
  const says = ownWords ?? t(isGone ? 'yesWithoutFile' : 'yes');
  return <div className="min-w-0">
    <Button ref={ref} variant="outline" size="md" data-testid="review-still-right" className={WIDE} busy={isMark ? board.busy.has(rowScope(row)) : board.checking} busyLabel={saving} waiting={isWaiting && !wantsName}
      aria-expanded={wantsName ? isNaming : undefined} aria-label={recheck('stillTrueLabel', { concept: row.name, answer: says })} onClick={onPress}>
      <Check size={ICON_SIZE.md} aria-hidden />{says}
    </Button>
    <p className={ANSWER_NOTE}>{isMark ? (board.aside === null ? t('yesNote') : t('yesNoteAside', { branch: board.aside.branch })) : recheck(isGone ? 'goneNote' : 'checkNote')}</p>
  </div>;
}

/** One answer for every question of the heap whose commits only tidied code. */
function AllTidied({ heap, board, rootPath, place, className }: { className?: string; heap: Heap; board: RecheckBoard; rootPath: string | null; place: Parameters<RecheckBoard['settle']>[2] }) {
  const t = useTranslations('changeBriefing.review');
  const correcting = useRunningCorrections(rootPath);
  if (heap.name !== 'tidy' || board.hold !== null || !board.canWrite) return null;
  const tidied = heap.questions.map((question) => question.row).filter((row) => canMarkStillTrue(row) && !board.uncommitted.has(row.docSlug!) && !correcting.has(row.docSlug!));
  if (tidied.length < 2) return null;
  return <button type="button" data-testid="recheck-all-still-true" disabled={board.busy.has(heap.name) || !board.steady} onClick={() => board.settle(heap.name, tidied, place)}
    className={controlClass({ shape: 'link', size: 'sm', tone: 'secondary', hoverInk: 'strong', className })}>{t('allTidied', { count: tidied.length })}</button>;
}
