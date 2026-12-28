import { useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { Check, X } from 'lucide-react';
import { useOpenFolderRoot } from '@/features/vault-ontology';
import { cn } from '@/shared/lib/cn';
import { isForWantOfName } from '@/shared/lib/git/use-git-hold-sentence';
import { gitDocumentAddress } from '@/shared/lib/navigation/git-address';
import type { CitedCode } from '@/shared/contract/document-recheck';
import { Button, buttonVariants } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import type { RecheckRow } from '../../model/recheck';
import { canMarkChecked, canMarkStillTrue, rowKey, rowScope } from '../../model/recheck-triage';
import type { Heap, Question } from '../../model/review-queue';
import { useShownTurn } from '@/widgets/agent-talk-panel';
import { forgetCorrection, isStanding, useCorrectionOf, useRunningCorrections } from '../../model/use-corrections';
import type { RecheckBoard } from '../../model/use-recheck-board';
import { Correction } from './Correction';
import { FOLDED_AWAY, FOLDED_ONLY, FOLDED_QUESTION, YIELDS } from './folded-question';
import { HoldNote } from './HoldNote';
import { NameForAnswer } from './NameForAnswer';
import { PressReceipts } from './PressReceipts';
import { checkedDay } from './recheck-copy';

const NOTE = 'mt-1.5 text-label text-[color:var(--color-text-tertiary)] [word-break:keep-all]';
const WIDE = 'w-full gap-2';

/** The two answers to one question, each with what it does under it. */
export function AnswerColumn({ question: { key, row }, heap, board, code, isReading, onSkip, onUndone, isInText = false }: {
  question: Question;
  heap: Heap;
  board: RecheckBoard;
  code: CitedCode | null;
  isReading: boolean;
  /** `null` when no other question waits. */
  onSkip: (() => void) | null;
  /** An answer to the question `key` is taken back. */
  onUndone: (key: string) => void;
  /** Inside a document's text, where the two answers stand beside each other. */
  isInText?: boolean;
}) {
  const t = useTranslations('changeBriefing.review');
  const rootPath = useOpenFolderRoot();
  const { turn, isBegun, isRunning } = useCorrectionOf(rootPath, row.docSlug);
  useShownTurn(turn);
  /** What the person last pressed; until then words typed before, or a correction on its way, open the field. */
  const [wrong, setWrong] = useState<{ key: string; isOpen: boolean } | null>(null);
  const isHeldOpen = turn !== null && isStanding(turn);
  const isWrong = isHeldOpen || (wrong?.key === key ? wrong.isOpen : isBegun);
  const skip = onSkip === null ? null : <button type="button" data-testid="review-skip" onClick={onSkip} className={controlClass({ shape: 'link', size: 'md', tone: 'secondary', hoverInk: 'strong', className: cn('justify-self-start', FOLDED_AWAY) })}>{t('notSure')}</button>;
  const receipts = isWrong ? null : <PressReceipts board={board} onUndone={onUndone} askedAbove={rowScope(row)} />;
  return <div data-testid="review-answers" className={cn('group/answers', isInText ? 'mt-4 grid grid-cols-2 gap-x-4 gap-y-3.5 @max-[36rem]/pane:grid-cols-1' : cn('space-y-3.5 @min-[64rem]/code:grid @min-[64rem]/code:grid-cols-2 @min-[64rem]/code:gap-x-3 @min-[64rem]/code:gap-y-3.5 @min-[64rem]/code:space-y-0', FOLDED_QUESTION.answers))}>
    <StillRight row={row} heap={heap} board={board} isReading={isReading || isRunning} />
    {row.docSlug === null ? null : <div className="min-w-0">
      <Button variant="outline" size="md" data-testid="review-wrong" aria-expanded={isWrong} disabled={isHeldOpen} aria-label={t('noLabel', { concept: row.name })} className={cn(WIDE, isWrong && 'border-[color:var(--color-text-primary)]')} onClick={() => {
        // Closed, it lets go of a turn that came to nothing; the words stay for the next press.
        if (isWrong) forgetCorrection(rootPath, row.docSlug!);
        setWrong({ key, isOpen: !isWrong });
      }}>
        <X size={ICON_SIZE.md} aria-hidden />{t('no')}
      </Button>
      <p className={cn(NOTE, isWrong && FOLDED_ONLY)}>{t('noNote')}</p>
    </div>}
    {isWrong && row.docSlug !== null ? <Correction row={row} docSlug={row.docSlug} code={code} mustCommit={canMarkStillTrue(row) && board.uncommitted.has(row.docSlug)} className={cn('col-span-full min-w-0', FOLDED_QUESTION.opened)} /> : null}
    {skip}
    {receipts}
  </div>;
}

function StillRight({ row, heap, board, isReading }: { row: RecheckRow; heap: Heap; board: RecheckBoard; isReading: boolean }) {
  const t = useTranslations('changeBriefing.review');
  const recheck = useTranslations('changeBriefing.recheck');
  const saving = useTranslations('settings.projectForm.actions')('saving');
  const locale = useLocale();
  const vaultPath = useOpenFolderRoot();
  const correcting = useRunningCorrections(vaultPath);
  /** The question whose answer waits for a name. */
  const [naming, setNaming] = useState<string | null>(null);
  const scope = rowScope(row);
  const place = { groupKey: heap.name, tier: heap.name === 'tidy' ? 'tidy' as const : 'first' as const, title: '', meta: '' };
  if (row.checkedOn !== undefined) {
    const uncheck = board.uncheckOf(row);
    return <div data-testid="recheck-checked" className="flex items-start justify-between gap-3 text-label text-[color:var(--color-text-secondary)]">
      <p className="[word-break:keep-all]">{recheck('checkedGoneOn', { date: checkedDay(locale, row.checkedOn) })}</p>
      {uncheck ? <button type="button" disabled={board.checking} onClick={uncheck} className={controlClass({ shape: 'link', size: 'sm', tone: 'strong', className: 'flex-none' })}>{recheck('undo')}</button> : null}
    </div>;
  }
  if (!board.canWrite) return null;
  const isMark = canMarkStillTrue(row);
  if (!isMark && !canMarkChecked(row)) return null;
  if (isMark && board.hold === null && board.uncommitted.has(row.docSlug!)) return <div data-testid="recheck-uncommitted">
    <p className="text-label text-[color:var(--color-text-secondary)] [word-break:keep-all]">{recheck('uncommitted')}</p>
    <Link {...gitDocumentAddress(row.docSlug!)} aria-label={recheck('openInGitLabel', { concept: row.name })} className={cn(buttonVariants({ variant: 'outline', size: 'md' }), 'mt-2 w-full')}>{recheck('openInGit')}</Link>
  </div>;
  const isGone = row.reason === 'stale' && row.pathGone === true;
  const wantsName = isMark && vaultPath !== null && isForWantOfName(board.hold);
  const isHeld = isMark && board.hold !== null && !wantsName;
  const isNaming = wantsName && (naming === rowKey(row) || board.notices[scope]?.kind === 'held');
  // It waits without being disabled, so the keyboard stays on it from one question to the next.
  const waits = !board.steady || isReading || (isMark && board.awaiting.has(rowKey(row)));
  const answer = () => {
    if (waits) return;
    if (isMark) board.settle(scope, [row], place);
    else board.check(row, isGone ? recheck('checkedGone') : undefined);
  };
  const says = t(isGone ? 'yesWithoutFile' : 'yes');
  const press = () => (wantsName ? setNaming(rowKey(row)) : answer());
  const tidied = heap.name === 'tidy' && board.hold === null ? heap.questions.map((question) => question.row).filter((tidy) => canMarkStillTrue(tidy) && !board.uncommitted.has(tidy.docSlug!) && !correcting.has(tidy.docSlug!)) : [];
  return <div className="min-w-0">
    <Button variant="outline" size="md" data-testid="review-still-right" className={WIDE} busy={isMark ? board.busy.has(scope) : board.checking} busyLabel={saving} waiting={waits && !isHeld && !wantsName} disabled={isHeld}
      aria-expanded={wantsName ? isNaming : undefined} aria-label={recheck('stillTrueLabel', { concept: row.name, answer: says })} onClick={press}>
      <Check size={ICON_SIZE.md} aria-hidden />{says}
    </Button>
    {isNaming ? <NameForAnswer key={scope} vaultPath={vaultPath!} onNamed={answer} onCancel={() => setNaming(null)} /> : isHeld ? <HoldNote hold={board.hold!} /> : null}
    <p className={cn(NOTE, (isNaming || isHeld) && FOLDED_ONLY)}>{isMark ? t('yesNote') : recheck(isGone ? 'goneNote' : 'checkNote')}</p>
    {tidied.length > 1 ? <div className={cn(FOLDED_QUESTION.opened, YIELDS.tidied)}><button type="button" data-testid="recheck-all-still-true" disabled={board.busy.has(heap.name) || !board.steady} onClick={() => board.settle(heap.name, tidied, place)}
      className={controlClass({ shape: 'link', size: 'sm', tone: 'secondary', hoverInk: 'strong', className: 'mt-1.5 @max-[44rem]/code:mt-0 @max-[44rem]/code:h-6' })}>{t('allTidied', { count: tidied.length })}</button></div> : null}
  </div>;
}
