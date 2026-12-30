import type { ReactNode } from 'react';
import { FileText, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { NamedPaths, WhyItStays } from '@/shared/contract/task-folders';
import { cn } from '@/shared/lib/cn';
import { folderName } from '@/shared/lib/work-status/work-tracks';

import { FOCUS_CLASS } from '../work-classes';

export function Why({ why }: { why: WhyItStays }) {
  const t = useTranslations('workStatus.worktreeCard.stay');
  if (!('named' in why)) return t(why.kind);
  return (
    <>
      {t(why.kind)}
      <span className="mt-2 grid grid-cols-[0.875rem_minmax(0,1fr)] gap-x-2">
        <FileText aria-hidden size={14} className="mt-0.5 text-[color:var(--color-text-tertiary)]" />
        <span className="text-[color:var(--color-text-primary)]"><Names of={why.named} isWhole /></span>
      </span>
    </>
  );
}

/** Files by their last name, or `isWhole` where the person has to go and find them. */
export function Names({ of: { paths, more }, isWhole = false }: { of: NamedPaths; isWhole?: boolean }) {
  const t = useTranslations('workStatus.worktreeCard');
  return <><span className="font-terminal text-code leading-code wrap-anywhere">{(isWhole ? paths : paths.map((path) => folderName(path))).join(', ')}</span>{more > 0 ? ` ${t('more', { count: more })}` : ''}</>;
}

export function Head({ title, text, said, children }: { title: string; text: ReactNode; said?: string | null; children?: ReactNode }) {
  return (
    <div className="-mt-3 px-3.5 pb-3.5">
      <h2 className="text-title leading-title font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{title}</h2>
      <div className="mt-0.5 text-body leading-body text-[color:var(--color-text-secondary)]">{text}</div>
      {children ? <div className="mt-3 grid">{children}</div> : null}
      {said ? <p role="alert" data-testid="worktree-card-said" className="mt-2.5 text-body leading-body text-[color:var(--color-text-primary)]">{said}</p> : null}
    </div>
  );
}

/** A group edge to edge. */
export function Band({ label, isRaised = false, children }: { label?: string; isRaised?: boolean; children: ReactNode }) {
  return (
    <section aria-label={label} className={cn('border-t border-[color:var(--color-divider)] px-3.5 py-2', isRaised && 'bg-[color:var(--color-overlay-2)]')}>
      {label ? <h3 className="py-1 text-label leading-label font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{label}</h3> : null}
      {children}
    </section>
  );
}

/** One thing of the worktree, what can be done with it at the right, and a quieter line under its name. */
export function Fact({ icon: Icon, name, isCode = false, isQuiet = false, note, acts }: { icon: LucideIcon; name: string; isCode?: boolean; /** It is named, and nothing happens to it. */ isQuiet?: boolean; note?: ReactNode; acts?: ReactNode }) {
  return (
    <div className="grid grid-cols-[0.875rem_minmax(0,1fr)_auto] grid-rows-[1.75rem_auto] items-center gap-x-2">
      <Icon aria-hidden size={14} className="text-[color:var(--color-text-tertiary)]" />
      <span title={name} className={cn('truncate', isQuiet ? 'text-[color:var(--color-text-tertiary)]' : 'text-[color:var(--color-text-primary)]', isCode ? 'font-terminal text-code leading-code' : 'text-body leading-body')}>{name}</span>
      <span className="-mr-1.5 flex flex-none items-center">{acts}</span>
      {note ? <span className="col-start-2 -col-end-1 -mt-0.5 pb-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">{note}</span> : null}
    </div>
  );
}

export function Act({ testId, onPress, children }: { testId: string; onPress: () => void; children: ReactNode }) {
  return <button type="button" data-testid={testId} onClick={onPress} className={cn('h-6 flex-none whitespace-nowrap rounded-chip px-1.5 text-label leading-label text-[color:var(--color-text-secondary)] transition-colors hover:bg-[color:var(--color-overlay-3)] hover:text-[color:var(--color-text-primary)]', FOCUS_CLASS)}>{children}</button>;
}

/** The presses at the card's foot, side by side. */
export function Acts({ isJoined = false, children }: { /** To the words above them. */ isJoined?: boolean; children: ReactNode }) {
  return <div className={cn('grid auto-cols-fr grid-flow-col gap-2 px-3.5 py-3', !isJoined && 'border-t border-[color:var(--color-divider)]')}>{children}</div>;
}
