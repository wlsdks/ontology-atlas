import { useEffect, useId, useRef } from 'react';
import { GitBranch } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { useTickets } from '@/shared/lib/tickets/use-tickets';
import { cn } from '@/shared/lib/cn';
import { useToast } from '@/shared/ui/toast/toast';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import type { WorktreeRow } from '@/shared/contract/work-status';

import { canBeChosen } from '../../../model/work/branch-choices';
import { goOnWith, type GoOnWith } from '../../../model/work/go-on-with';
import type { WorktreeForm } from '../new-worktree/use-worktree-form';
import { useWhen } from '../new-worktree/use-when';
import { FOCUS_CLASS } from '../work-classes';

const MOST_BOXES = 8;
/** Names the notice that a sentence was replaced. */
const REPLACED = 'work-go-on-replaced';
const NOTHING: never[] = [];

export interface GoOnRowsProps {
  form: WorktreeForm;
  /** The worktrees this screen reads, of the form's project. */
  worktrees: readonly WorktreeRow[];
  tasksOn: ReadonlySet<string>;
  baseBranch: string;
  /** The keys go on to the sentence. */
  onChosen: () => void;
  nowMs: number;
}

/**
 * What earlier work left. A press fills the sentence or chooses the branch, and starts nothing. It never adds to a
 * sentence, which would give one agent two jobs: it takes its place, and what a person wrote themselves can be put back.
 */
export function GoOnRows({ form, worktrees, tasksOn, baseBranch, onChosen, nowMs }: GoOnRowsProps) {
  const t = useTranslations('workStatus.startWork.start');
  const ofUndo = useTranslations('workStatus.startWork.keep');
  const toast = useToast();
  const latest = useRef({ form, toast });
  useEffect(() => {
    latest.current = { form, toast };
  });
  useEffect(() => () => latest.current.toast.dismiss(REPLACED), []);
  const titleId = useId();
  const when = useWhen(nowMs);
  const { value: list } = useTickets(form.place, null);
  const branchThere = (name: string | null) => form.branches.choices?.find((choice) => choice.reference === `refs/heads/${name}` && canBeChosen(choice)) ?? null;
  const rows = goOnWith({ tickets: list?.kind === 'read' ? list.rows : NOTHING, worktrees: worktrees.filter(({ branch }) => branchThere(branch) !== null), tasksOn });
  if (rows.length === 0) return null;
  const wordsOf = (left: GoOnWith) => (left.is === 'ticket' ? t('goOnWords', { ticket: left.number, title: left.title }) : null);
  const choose = (left: GoOnWith) => {
    const { text, goesOnWith: before } = form.box;
    const isOwn = text.trim() !== '' && rows.every((row) => wordsOf(row) !== text);
    const goesOnWith = branchThere(left.branch)?.reference ?? null;
    const words = wordsOf(left);
    form.edit({ text: words ?? (isOwn ? text : ''), goesOnWith, preview: null });
    if (left.is === 'ticket' && isOwn) {
      const putBack = () => {
        const now = latest.current.form;
        if (now.box.text === words && !now.isMaking) now.edit({ text, goesOnWith: before, preview: null });
      };
      toast.show(t('wordsReplaced', { ticket: left.number }), 'info', { label: ofUndo('undo'), onClick: putBack, undoes: true }, { offer: REPLACED });
    }
    onChosen();
  };
  return (
    <section aria-labelledby={titleId} data-testid="work-go-on" className="motion-swap-in mt-7 motion-reduce:[animation:none]">
      <h3 id={titleId} className="px-1 pb-2 text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-secondary)]">{t('goOnTitle')}</h3>
      <ul className="border-t border-[color:var(--color-border-soft)]">
        {rows.map((left) => (
          <li key={left.is === 'ticket' ? left.number : left.branch} className="border-b border-[color:var(--color-border-soft)]">
            <button type="button" data-testid="work-go-on-row" disabled={form.isMaking} onClick={() => choose(left)} className={cn('flex h-14 w-full items-center gap-4 rounded-chip px-1 text-left transition-colors hover:bg-[color:var(--color-overlay-1)]', FOCUS_CLASS)}>
              <span className="min-w-0 flex-1">
                <span className={cn('block truncate text-body-lg leading-body-lg text-[color:var(--color-text-primary)]', left.is === 'branch' && 'font-mono text-body')}>{left.is === 'ticket' ? left.title : left.branch}</span>
                <span className="block truncate text-label leading-label text-[color:var(--color-text-tertiary)]">{left.is === 'ticket' ? t('goOnTicket', { ticket: left.number }) : [t('goOnBranch', { base: baseBranch }), left.lastCommitAtMs === null ? null : when(left.lastCommitAtMs)].filter((part) => part !== null).join(', ')}</span>
              </span>
              {left.is === 'ticket' ? <Points count={left.points} /> : (
                <span className="flex flex-none items-center gap-1.5 text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">
                  <GitBranch size={ICON_SIZE.md} aria-hidden />
                  {left.commits === null ? null : t('goOnCommits', { count: left.commits })}
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** How many points of a ticket are open: as so many empty boxes while they can be counted at a glance. */
function Points({ count }: { count: number }) {
  const t = useTranslations('workStatus.startWork.start');
  return (
    <span className="flex flex-none items-center gap-1 text-label leading-label tabular-nums text-[color:var(--color-text-secondary)]">
      {count > MOST_BOXES ? null : Array.from({ length: count }, (_, index) => <span key={index} aria-hidden className="size-3 rounded-micro border border-[color:var(--color-border-strong)]" />)}
      <span className="pl-1">{t('goOnPoints', { count })}</span>
    </span>
  );
}
