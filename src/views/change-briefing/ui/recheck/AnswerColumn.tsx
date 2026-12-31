import { useRef, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { Check, X } from 'lucide-react';
import { useOpenFolderRoot } from '@/features/vault-ontology';
import { cn } from '@/shared/lib/cn';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { isForWantOfName } from '@/shared/lib/git/use-git-hold-sentence';
import type { CitedCode } from '@/shared/contract/document-recheck';
import { Button } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';
import { RowDisclosure } from '@/shared/ui/controls/row-disclosure';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import type { RecheckRow } from '../../model/recheck';
import { canMarkChecked, canMarkStillTrue, rowKey, rowScope } from '../../model/recheck-triage';
import { editsOf, type Heap, type Question } from '../../model/review-queue';
import { useShownTurn } from '@/widgets/agent-talk-panel';
import { forgetCorrection, isStanding, useCorrectionOf, useRunningCorrections } from '../../model/use-corrections';
import type { RecheckBoard } from '../../model/use-recheck-board';
import { AcceptCorrection, OwnWords } from './agent/ProposedCorrection';
import { ANSWER_NOTE } from './answer-note';
import { GUTTER, ONLY_NARROW, ONLY_WIDE } from './code-question-layout';
import { Correction } from './Correction';
import { HoldNote, UncommittedNote } from './HoldNote';
import { NameForAnswer } from './NameForAnswer';
import { PressReceipts, receiptsOf } from './PressReceipts';
import { checkedDay } from './recheck-copy';

const WIDE = 'w-full gap-2';
const isFileGone = (row: RecheckRow) => row.reason === 'stale' && row.pathGone === true;

/** The answers at the foot of a question about code, in one place at every width, or inside a document's text. */
const LAYOUT = {
  foot: {
    whole: cn('flex max-h-[40dvh] flex-none flex-col border-t border-[color:var(--color-divider)] py-3.5', GUTTER),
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
const FOUR_SLOTS = 'grid-cols-[repeat(3,minmax(0,16rem))_minmax(0,1fr)] @max-[60rem]/code:grid-cols-2';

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
  const wrongButton = useRef<HTMLButtonElement>(null);
  const rightButton = useRef<HTMLButtonElement>(null);
  const layout = LAYOUT[isInText ? 'text' : 'foot'];
  const scope = rowScope(row);
  const isMark = canMarkStillTrue(row);
  const isHeldOpen = turn !== null && isStanding(turn);
  const isWrong = board.canWrite && row.docSlug !== null && (isHeldOpen || (wrong?.key === key ? wrong.isOpen : isBegun));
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
  const correct = (words: typeof edits | Parameters<RecheckBoard['correct']>[1]) => {
    if (!waits) board.correct(row, words, place);
  };
  /** The document takes a change now: nothing of the person's waits in it, and Git can commit. */
  const takesChange = board.hold === null && !board.uncommitted.has(row.docSlug ?? '');
  const press = () => {
    if (!wantsName) return answer();
    setWrong({ key, isOpen: false });
    setNaming(rowKey(row));
  };
  const openWrong = (isOpen: boolean) => {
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

  const opened = <div data-testid="review-opened" className={layout.opened}>
    <RowDisclosure key={`fix:${key}`} id={`review-fix:${key}`} open={isWrong}>
      {row.docSlug === null ? null : hasEdits && !isHeldOpen ? <OwnWords key={key} memoryKey={`review-own-words:${rootPath}:${question.reading!.runId}:${row.docSlug}`} edits={edits} isBusy={board.busy.has(scope)} isWaiting={waits} onSave={correct} />
        : <Correction row={row} docSlug={row.docSlug} code={code} mustCommit={isMark && board.uncommitted.has(row.docSlug)} onLeave={leaveWrong} />}
    </RowDisclosure>
    <RowDisclosure key={`name:${key}`} id={`review-name:${key}`} open={isNaming}>
      {rootPath === null ? null : <NameForAnswer key={scope} vaultPath={rootPath} onNamed={answer} onCancel={cancelNaming} />}
    </RowDisclosure>
    <RowDisclosure id="review-receipts" open={!isWrong && receiptsOf(board, scope) !== null}>
      <PressReceipts board={board} onUndone={onUndone} askedAbove={scope} />
    </RowDisclosure>
  </div>;
  const skip = onSkip === null ? null : <button type="button" data-testid="review-skip" aria-label={t('notSure')} onClick={onSkip} className={controlClass({ shape: 'link', size: 'lg', tone: 'secondary', hoverInk: 'strong', className: cn('whitespace-nowrap', !isInText && (hasEdits ? 'h-10 justify-self-end @max-[60rem]/code:justify-self-start' : 'col-start-3 row-start-1 h-10 justify-self-end')) })}>
    {isInText ? t('notSure') : <><span className={ONLY_WIDE}>{t('notSure')}</span><span className={ONLY_NARROW}>{t('notSureShort')}</span></>}
  </button>;
  const tidied = <AllTidied heap={heap} board={board} rootPath={rootPath} place={place} className={isInText ? undefined : TIDIED} />;
  const slots = <div className={cn(layout.slots, hasEdits && FOUR_SLOTS)}>
    {board.canWrite ? <>
      {hasEdits && takesChange ? <AcceptCorrection edits={edits} isBusy={board.busy.has(scope)} isWaiting={waits} onAccept={() => correct(edits)} /> : null}
      <StillRight ref={rightButton} says={hasEdits ? t('correction.keep') : undefined} row={row} board={board} isWaiting={waits} isNaming={isNaming} wantsName={wantsName} onPress={press} />
      {row.docSlug === null ? null : <div className="min-w-0">
        <Button ref={wrongButton} variant="outline" size="md" data-testid="review-wrong" aria-expanded={isWrong} disabled={isHeldOpen} aria-label={hasEdits ? undefined : t('noLabel', { concept: row.name })} className={cn(WIDE, isWrong && 'border-[color:var(--color-text-primary)]')} onClick={() => openWrong(!isWrong)}>
          {hasEdits ? t('correction.own') : <><X size={ICON_SIZE.md} aria-hidden />{t('no')}</>}
        </Button>
        <p className={ANSWER_NOTE}>{t(hasEdits ? 'correction.ownNote' : 'noNote')}</p>
      </div>}
    </> : <p data-testid="review-read-only" className="col-span-2 flex min-h-10 items-center text-body text-[color:var(--color-text-secondary)] [word-break:keep-all] @max-[36rem]/pane:col-span-1">{t('exampleReadOnly')}</p>}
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
    <p className={ANSWER_NOTE}>{isMark ? t('yesNote') : recheck(isGone ? 'goneNote' : 'checkNote')}</p>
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
