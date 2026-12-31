import { GitBranch } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { Link } from '@/shared/ui/routing/link';

import { FOCUS_CLASS } from '../work-classes';

/** The branch of a task, and the way to it in Git where `isInGit`: Git shows the repository around the open folder alone. */
export function TaskBranch({ task: { branch }, isInGit }: { task: Pick<StartedTask, 'branch'>; isInGit: boolean }) {
  const t = useTranslations('workStatus.startWork.start');
  const words = <><GitBranch aria-hidden size={13} className="flex-none" /><span className="truncate font-terminal text-code leading-code [font-variant-ligatures:none]">{branch}</span></>;
  const look = 'flex min-w-20 max-w-full items-center gap-1.5';
  if (!isInGit) return <span className={look}>{words}</span>;
  return (
    <Link to="/$locale/git/" search={{ at: `branch:${branch}` }} data-testid="work-branch-in-git" aria-label={t('branchInGit', { branch })} className={cn(look, 'h-7 rounded-micro transition-colors hover:text-[color:var(--color-text-primary)]', FOCUS_CLASS)}>
      {words}
    </Link>
  );
}
