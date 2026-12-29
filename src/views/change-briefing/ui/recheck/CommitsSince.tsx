import { useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import type { CitedCode } from '@/shared/contract/document-recheck';
import { cn } from '@/shared/lib/cn';
import { RowButton } from '@/shared/ui';
import type { RecheckRow } from '../../model/recheck';
import type { RecheckBoard } from '../../model/use-recheck-board';
import { EVIDENCE_GUTTER, PART } from './code-question-layout';
import { shortDate } from './recheck-copy';

const COMMITS_SHOWN = 3;

/** The commits that changed the code since the description was checked, newest first; nothing until Git has told them all. */
export function CommitsSince({ row, board, code }: { row: RecheckRow; board: RecheckBoard; code: CitedCode | null }) {
  const t = useTranslations('changeBriefing.review');
  const recheck = useTranslations('changeBriefing.recheck');
  const locale = useLocale();
  const [showsAll, setShowsAll] = useState(false);
  const changes = board.changesOf(row);
  if (changes !== null && !changes.areCommitsRead) return null;
  const told = board.triage.changes.get((row.behind ?? row).commit ?? '');
  const removals = [...new Map((code?.places ?? []).flatMap(({ removedBy }) => (removedBy ? [[removedBy.commit, removedBy] as const] : []))).values()];
  const last = told ? [{ commit: told.commit, subject: told.title, committedAt: told.committedAt }] : [];
  const isUnread = changes !== null && changes.commits === null;
  const commits = changes?.commits ?? (removals.length > 0 ? removals : last);
  /** The one commit the row names is not all of them. */
  const isCounted = changes !== null ? !isUnread : removals.length > 0;
  const shown = showsAll ? commits : commits.slice(0, COMMITS_SHOWN);
  if (commits.length === 0 && !isUnread) return null;
  return <div data-testid="review-commits" className={cn(PART, EVIDENCE_GUTTER, 'pb-2.5 text-body')}>
    {isUnread ? <p className="pt-2.5 text-[color:var(--color-text-tertiary)]">{recheck('commitsUnread')}</p> : null}
    {isCounted ? <h4 className="flex min-h-10 items-center font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t('commitsSince', { count: commits.length })}</h4> : null}
    <ul className={isCounted ? undefined : 'pt-2.5'}>
      {shown.map(({ commit, subject, committedAt }) => <li key={commit} data-testid="recheck-commit" className="grid h-6 grid-cols-[4.5rem_minmax(0,1fr)] items-center">
        <time dateTime={committedAt} className="truncate text-[color:var(--color-text-tertiary)]">{shortDate(locale, new Date(committedAt))}</time>
        <span title={subject} className="truncate text-[color:var(--color-text-secondary)]">{subject}</span>
      </li>)}
    </ul>
    {commits.length > shown.length ? <RowButton size="sm" hoverInk="strong" className="h-6 w-auto pl-18 text-body" onClick={() => setShowsAll(true)}>{recheck('moreCommits', { count: commits.length - shown.length })}</RowButton> : null}
  </div>;
}
