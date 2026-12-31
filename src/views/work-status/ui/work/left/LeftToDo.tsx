import type { ReactNode } from 'react';
import { Check, Cloud, Copy, GitBranch, Laptop, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { cn } from '@/shared/lib/cn';

import { stepOf, type Step } from '../../../model/work/asked-steps';
import { isLeft, type Left, type LeftTree } from '../../../model/work/left-to-do';
import { FOCUS_CLASS } from '../work-classes';

export const LEFT_ICON: Record<Left['is'], LucideIcon> = { uncommitted: Laptop, here: Laptop, pushed: Cloud, beyond: GitBranch, checking: GitBranch, nothing: GitBranch };
export const LEFT_CLASS = 'rounded-panel bg-[color:var(--color-overlay-3)] shadow-[inset_0_1px_0_var(--color-overlay-2)]';
const NAME_CLASS = 'font-terminal text-code leading-code [font-variant-ligatures:none]';

const code = (inner: ReactNode) => <code className={NAME_CLASS}>{inner}</code>;

const valuesOf = (tree: LeftTree, base: string) => ({ name: tree.name, base, of: tree.isBranch ? 'branch' : 'folder' });

/** What to say to the agent, as plain letters. */
export const plainWords = (t: ReturnType<typeof useTranslations<'workStatus.left'>>, step: Step, tree: LeftTree, base: string): string =>
  t.markup(`words.${step}`, { ...valuesOf(tree, base), code: (inner) => inner });

/** What to say to the agent, to read and to copy: nothing here sends it. */
export function Words({ step, tree, base }: { step: Step; tree: LeftTree; base: string }) {
  const t = useTranslations('workStatus.left');
  const { state, copy } = useCopyFeedback();
  const isCopied = state === 'copied';
  return (
    <div className="mt-2.5 flex items-start gap-2 rounded-card bg-[color:var(--color-overlay-recessed)] py-1.5 pl-3 pr-1.5">
      <p data-testid="work-left-words" className="min-w-0 flex-1 select-text py-1 text-body leading-body text-[color:var(--color-text-primary)] break-keep wrap-anywhere">{t.rich(`words.${step}`, { ...valuesOf(tree, base), code })}</p>
      <button
        type="button"
        data-testid="work-left-copy"
        aria-label={t(isCopied ? 'copied' : state === 'failed' ? 'notCopied' : 'copy')}
        title={t('copy')}
        onClick={() => void copy(plainWords(t, step, tree, base))}
        className={cn('grid size-7 flex-none place-items-center rounded-chip text-[color:var(--color-text-secondary)] transition-colors hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-primary)]', FOCUS_CLASS)}
      >
        {isCopied ? <Check aria-hidden size={14} /> : <Copy aria-hidden size={14} />}
      </button>
      <span role="status" className="sr-only">{isCopied ? t('copied') : state === 'failed' ? t('notCopied') : ''}</span>
    </div>
  );
}

/** What a session of another app left to do, a card for each worktree: at rest what to say to its agent, and while it works only where its work is. */
export function LeftToDo({ trees, base, isAtRest, saysNothingLeft = false }: { trees: readonly LeftTree[]; /** The base branch's name. */ base: string; /** Whether nobody works in it now. */ isAtRest: (tree: LeftTree) => boolean; saysNothingLeft?: boolean }) {
  const t = useTranslations('workStatus.left');
  const cards = trees.filter(isLeft);
  const rest = saysNothingLeft ? trees.filter((tree) => !isLeft(tree)) : [];
  return (
    <>
      {cards.length > 0 ? (
        <ul aria-label={t('title')} className="grid flex-none gap-2">
          {cards.map((tree) => {
            const { left } = tree;
            const Icon = LEFT_ICON[left.is];
            const says = left.is === 'nothing' ? '' : left.is === 'checking' ? t('says.checking') : t(`says.${left.is}`, { count: left.count, base });
            const step = isAtRest(tree) ? stepOf(left) : null;
            return (
              <li key={tree.id} data-testid="work-left" data-left={left.is} className={cn('flex gap-2.5 p-4', LEFT_CLASS)}>
                <span className="grid h-6 w-4 flex-none place-items-center text-[color:var(--color-text-secondary)]"><Icon aria-hidden size={16} /></span>
                <div className="min-w-0 flex-1">
                  <h3 className="text-title leading-title font-[var(--font-weight-emphasis)] tabular-nums text-[color:var(--color-text-primary)]">{says}</h3>
                  {step ? <p className="pt-0.5 text-body leading-body text-[color:var(--color-text-secondary)]">{t('tell')}</p> : <p title={tree.name} className={cn(NAME_CLASS, 'truncate pt-1 text-[color:var(--color-text-secondary)]')}>{tree.name}</p>}
                  {step ? <Words step={step} tree={tree} base={base} /> : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
      {rest.map((tree) => (
        <p key={tree.id} data-testid="work-nothing-left" className="flex flex-none items-center gap-3 px-4 py-1 text-body leading-body text-[color:var(--color-text-secondary)]">
          <span className="grid w-5 flex-none place-items-center"><GitBranch aria-hidden size={16} /></span>
          <span className="flex-none">{t('nothing')}</span>
          <span title={tree.name} className={cn(NAME_CLASS, 'ml-auto min-w-0 truncate')}>{tree.name}</span>
        </p>
      ))}
    </>
  );
}
