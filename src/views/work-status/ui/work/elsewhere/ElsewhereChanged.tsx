import { useEffect, useRef, type RefObject } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { ListRow, Monitor } from '@/widgets/work-monitor';

import { filesOf, isLeft, type LeftTree } from '../../../model/work/left-to-do';
import { LeftFilesCard } from '../left/LeftFilesCard';
import { LeftToDo } from '../left/LeftToDo';
import { RAISED_CLASS, RESULT_GROUND_CLASS, RESULT_WIDTH_CLASS } from '../work-classes';

/** What a session left to do in the worktrees it worked in, and the files it changed. `beside` its steps it is the panel a task's result has, else it stands over them. */
export function ElsewhereChanged({ ref, monitor, session, trees, form, isAtRest, commitsAsked }: { ref?: RefObject<HTMLElement | null>; monitor: Monitor; session: ListRow; trees: readonly LeftTree[]; form: 'beside' | 'over'; isAtRest: (tree: LeftTree) => boolean; /** Rises when its commits were asked for from its request, which alone lists them. */ commitsAsked: number }) {
  const t = useTranslations('workStatus');
  const files = filesOf(trees);
  return (
    <aside ref={ref} aria-label={t('left.title')} data-testid="work-elsewhere-changed" className={cn('flex min-w-0 flex-col gap-3', form === 'beside' ? cn('min-h-0 flex-none overflow-y-auto', RESULT_GROUND_CLASS, RESULT_WIDTH_CLASS) : '-mx-4')}>
      {commitsAsked > 0 ? <AskedCommits monitor={monitor} session={session} asked={commitsAsked} /> : null}
      <LeftToDo trees={trees} base={monitor.baseBranch ?? ''} isAtRest={isAtRest} saysNothingLeft={trees.some(isLeft)} />
      {files ? <LeftFilesCard key={files.tree.id} of={files} isOneOfSeveral={trees.length > 1} isMapOfThis={monitor.map === 'same'} nowMs={monitor.nowMs} /> : null}
    </aside>
  );
}

function AskedCommits({ monitor, session, asked }: { monitor: Monitor; session: ListRow; asked: number }) {
  const t = useTranslations('workStatus');
  const list = useRef<HTMLElement>(null);
  const read = monitor.activity.get(session.agent.worktreeId ?? '');
  const commits = read && !read.onBase ? (read.commits ?? []) : [];
  // Newer WebKit and Chromium answer with a promise, which is no clean-up for React to call.
  useEffect(() => void list.current?.scrollIntoView({ block: 'nearest' }), [asked]);
  if (commits.length === 0) return null;
  return (
    <section ref={list} data-testid="monitor-commits" className={cn('flex-none rounded-panel py-2', RAISED_CLASS)}>
      <h3 className="flex h-8 items-center px-4 text-body leading-body font-[var(--font-weight-emphasis)] tabular-nums">{t('row.commits', { count: commits.length })}</h3>
      <ul>
        {commits.map(({ hash, subject }) => (
          <li key={hash} title={subject} className="flex h-7 min-w-0 items-center gap-4 px-4">
            <code className="flex-none font-terminal text-code leading-code text-[color:var(--color-text-tertiary)]">{hash.slice(0, 7)}</code>
            <span className="truncate text-body leading-body text-[color:var(--color-text-secondary)]">{subject}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
