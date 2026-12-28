import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { isForWantOfName } from '@/shared/lib/git/use-git-hold-sentence';
import { controlClass } from '@/shared/ui/control-class';
import { rowKey } from '../../model/recheck-triage';
import type { RecheckBoard } from '../../model/use-recheck-board';
import { FOLDED_QUESTION, YIELDS } from './folded-question';
import { NoticeLine } from './NoticeLine';

/** The last answer that was written, with its Undo, which brings its question back; and what a press could not do. */
export function PressReceipts({ board, onUndone, askedAbove }: {
  board: RecheckBoard;
  onUndone: (key: string) => void;
  /** The scope of the question on screen: a name its answer waits for is asked there, not told here. */
  askedAbove?: string;
}) {
  const review = useTranslations('changeBriefing.review');
  const last = Object.entries(board.presses).at(-1);
  // A document with an edit Git has not committed is told where its question is asked.
  const notices = Object.entries(board.notices).filter(([scope, notice]) => notice.kind !== 'uncommitted' && !(scope === askedAbove && notice.kind === 'held' && isForWantOfName(board.hold)));
  const rows = [board.triage.first, board.triage.tidy].flatMap(({ groups }) => groups.flatMap((group) => group.rows));
  const edited = new Set(notices.flatMap(([, notice]) => (notice.kind === 'edited' ? notice.keys : [])));
  const editedNames = rows.filter((row) => edited.has(rowKey(row))).map((row) => row.name).join(', ');
  if (!last && notices.length === 0) return null;
  return <div data-testid="review-receipts" data-opened="receipts" className={cn('col-span-full space-y-1.5', askedAbove !== undefined && FOLDED_QUESTION.opened, askedAbove !== undefined && YIELDS.receipts)}>
    {last ? <LastAnswer names={last[1].names} isBusy={board.busy.has(last[0])} onUndo={() => {
      board.undo(last[0]);
      onUndone(last[1].rows[0]!.key);
    }} /> : null}
    {last && last[1].rewritten.length > 0 ? <NoticeLine notice={{ kind: 'rewritten', names: last[1].rewritten }} /> : null}
    {last && last[1].diskDiffers.length > 0 ? <NoticeLine notice={{ kind: 'disk-differs', names: last[1].diskDiffers }} /> : null}
    {editedNames ? <p role="status" className="text-label text-[color:var(--color-text-secondary)] [word-break:keep-all]">{review('leftEdited', { names: editedNames })}</p> : null}
    {notices.map(([scope, notice]) => <NoticeLine key={scope} notice={notice} />)}
  </div>;
}

function LastAnswer({ names, isBusy, onUndo }: { names: readonly string[]; isBusy: boolean; onUndo: () => void }) {
  const t = useTranslations('changeBriefing.recheck');
  const review = useTranslations('changeBriefing.review');
  return <div data-testid="recheck-settled" className="flex items-baseline justify-between gap-3 text-label text-[color:var(--color-text-secondary)]">
    <p role="status" className="min-w-0 [overflow-wrap:anywhere] [word-break:keep-all]">{names.length === 1 ? review('answered', { concept: names[0]! }) : t('settled', { count: names.length })}</p>
    <button type="button" data-testid="recheck-undo" disabled={isBusy} onClick={onUndo} className={controlClass({ shape: 'link', size: 'sm', tone: 'strong', className: 'flex-none' })}>{t('undo')}</button>
  </div>;
}
