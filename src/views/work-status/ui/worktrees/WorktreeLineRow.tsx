import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { stepAgeOf } from '@/shared/lib/work-status/signals/step-age';
import type { WorktreeLine } from '@/shared/lib/work-status/signals/worktree-groups';
import type { WorktreeActivity } from '@/shared/lib/work-status/tauri-work-status';

import type { MonitorSession } from '../../model/monitor-view';
import { sessionColour } from '../bar/session-colour';
import { BranchName } from '../BranchName';
import { SessionTile } from '../SessionTile';
import { RunningChip } from '../sessions/StateWord';
import { useCommitAge } from '../use-commit-age';
import { justChanged } from './file-squares';
import { FileSquares } from './FileSquares';

/** An older read of a worktree's files says its age; a worktree at work is read more often than this. */
const OLD_READ_MS = 120_000;

function useAge(nowMs: number) {
  const t = useTranslations('workStatus');
  return (sinceMs: number) => {
    const { key, values } = stepAgeOf(sinceMs, nowMs, 'active').text;
    return t(key, values);
  };
}

/** Who is at work here: the first session by name, the others by their tiles. */
function SessionsHere({ line: { sessions }, selectedKey, onSelect, nowMs }: { line: WorktreeLine; selectedKey: string | null; onSelect: (key: string) => void; nowMs: number }) {
  const t = useTranslations('workStatus.trees');
  return sessions.map(({ session, home }, place) => {
    const name = home ? session.name : t('subagent', { session: session.name });
    const { line, group } = session.agent;
    return (
      <span key={session.key} className={cn('flex items-center gap-2', place === 0 ? 'min-w-0' : 'flex-none')}>
        <button
          type="button"
          aria-pressed={session.key === selectedKey}
          aria-label={place === 0 ? undefined : name}
          title={name}
          onClick={() => onSelect(session.key)}
          className="flex min-w-0 items-center gap-2 rounded-chip outline-hidden hover:text-[color:var(--color-text-primary)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]"
        >
          <SessionTile number={session.number} hue={session.hue} />
          {place === 0 ? <span className="truncate">{name}</span> : null}
        </button>
        {place === 0 && home && group === 'working' && line.kind === 'step' && line.step.running ? <RunningChip hue={session.hue} sinceMs={line.sinceMs} nowMs={nowMs} /> : null}
      </span>
    );
  });
}

export interface WorktreeLineRowProps {
  line: WorktreeLine;
  activity: WorktreeActivity | undefined;
  baseBranch: string | null;
  selected: MonitorSession | null;
  onSelect: (key: string) => void;
  nowMs: number;
}

/** One worktree: its branch with who works there, what is left in it, and how far it stands from the base. */
export function WorktreeLineRow({ line, activity, baseBranch, selected, onSelect, nowMs }: WorktreeLineRowProps) {
  const t = useTranslations('workStatus');
  const ageOf = useAge(nowMs);
  const commitAge = useCommitAge();
  const { worktree, left, sessions } = line;
  const marked = selected !== null && sessions.some(({ session }) => session.key === selected.key);
  const only = sessions.length === 1 ? sessions[0].session : null;
  const subject = activity?.commits?.[0]?.subject;

  const leftWords = {
    commits: () => (left.kind === 'commits' ? t('trees.ahead', { count: left.count }) : null),
    nothing: () => t('trees.unchanged'),
    reading: () => t('computer.verdict.first'),
    unread: () => t('computer.verdict.unread'),
    missing: () => t('worktree.missing'),
  };
  const standing = [
    activity?.behind && baseBranch ? t('trees.behind', { count: activity.behind, base: baseBranch }) : null,
    worktree.lastCommitAt === null ? null : t('trees.lastCommit', { age: t('age.ago', { age: commitAge(nowMs - worktree.lastCommitAt * 1000) }) }),
  ].filter(Boolean).join(', ');
  const readAtMs = activity?.readAtMs;

  return (
    <li
      data-testid="worktree-line"
      data-worktree-id={worktree.id}
      data-left={left.kind}
      data-marked={marked || undefined}
      className={cn(
        'grid min-h-16 grid-cols-[352px_minmax(0,1fr)_auto] rounded-panel px-4 text-body leading-body min-[1200px]:grid-cols-[472px_minmax(0,1fr)_auto] min-[1800.02px]:grid-cols-[612px_minmax(0,1fr)_auto]',
        left.kind === 'files' && 'bg-[color:var(--color-elevated)]',
      )}
      style={marked ? { boxShadow: `inset 0 0 0 1px ${sessionColour(selected.hue)}` } : undefined}
    >
      <div className="min-w-0 pr-6 pt-2.75">
        <BranchName branch={worktree.branch ?? worktree.path} className="text-body-lg leading-body-lg text-[color:var(--color-text-primary)]" />
        <div className="flex h-5.5 min-w-0 items-center gap-2 text-[color:var(--color-text-secondary)]">
          {sessions.length > 0
            ? <SessionsHere line={line} selectedKey={selected?.key ?? null} onSelect={onSelect} nowMs={nowMs} />
            : subject ? <span className="truncate text-[color:var(--color-text-tertiary)]" title={subject}>{subject}</span> : null}
        </div>
      </div>
      <div className={cn('min-w-0 self-center text-[color:var(--color-text-tertiary)]', left.kind === 'files' && 'py-6')}>
        {left.kind === 'files'
          ? (
            <div className="flex items-center gap-4">
              <span className="w-35 flex-none whitespace-nowrap tabular-nums">
                {t.rich('trees.uncommitted', { count: left.count, figure: chunks => <span className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{chunks}</span> })}
              </span>
              <div className="min-w-0 flex-1">
                <FileSquares count={left.count} glowing={justChanged(activity?.files ?? [], nowMs)} colour={sessionColour(only?.hue ?? null)} />
              </div>
            </div>
          )
          : <span className="block truncate">{leftWords[left.kind]()}</span>}
      </div>
      <div className="min-w-35 self-center pl-6 text-right tabular-nums text-[color:var(--color-text-tertiary)]">
        {standing}
        {left.kind === 'files' && readAtMs !== undefined && nowMs - readAtMs > OLD_READ_MS ? <span className="block">{t('trees.read', { age: t('age.ago', { age: ageOf(readAtMs) }) })}</span> : null}
      </div>
    </li>
  );
}
