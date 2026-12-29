import { GitBranch } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import type { BranchesTile as Tile, CleanUpLayout } from '../../model/clean-up-layout';

/** The merged branches without a worktree, on one tile. `gone` holds the names of those that went. */
export function BranchesTile({ tile: { shown, more, width }, count, gone, hidden, layout: { nameWidth, rowHeight } }: { tile: Tile; count: number; gone: ReadonlySet<string>; hidden: string; layout: CleanUpLayout }) {
  const t = useTranslations('thisComputer.cleanUp');
  return (
    <li data-testid="clean-up-branches" className="flex items-center overflow-hidden rounded-chip bg-[color:var(--color-elevated)] pr-4" style={{ width, height: rowHeight }}>
      <div className="flex-none pl-4 pr-3" style={{ width: nameWidth }}>
        <p className="text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t('branches', { count })}</p>
        <p>{t('noWorktree')}</p>
      </div>
      <div className="flex min-w-0 items-center gap-5">
        {shown.map(({ name }) => (
          <span key={name} title={name} className={cn('flex min-w-0 items-center gap-2 font-mono text-label', gone.has(name) && 'opacity-55')}><GitBranch aria-hidden className="size-3.5 flex-none" /><span className="truncate">{name}</span></span>
        ))}
        {more > 0 ? <span title={hidden} className="flex-none">{t('more', { count: more })}</span> : null}
      </div>
    </li>
  );
}
