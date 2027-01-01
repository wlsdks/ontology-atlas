import { useNavigate } from '@tanstack/react-router';
import { useTranslations } from 'use-intl';

import { arrivingSession } from '@/shared/lib/navigation/session-arrival';
import { repositoryAsked, useAskedWorktree, useIsNewWorktreeOpen } from '@/shared/lib/work-status/new-worktree-window';

import { useTaskProjects } from '../../../model/work/task-projects';
import { useWorkRepository } from '@/widgets/work-monitor';
import { NewWorktreeDialog } from './NewWorktreeDialog';
import { useAskingTasks } from './use-asking-tasks';

/** The window over a screen that is not Work. It takes the person to Work only where they press for it. */
export function NewWorktreeApart({ onExited }: { onExited: () => void }) {
  const t = useTranslations('workStatus.startWork.cannot');
  const navigate = useNavigate({ from: '/$locale' });
  const isOpen = useIsNewWorktreeOpen();
  const { root: works, home, isRootKnown, choose } = useWorkRepository(true);
  const asked = useAskedWorktree();
  const root = asked === null ? works : repositoryAsked(asked, works);
  const projects = useTaskProjects(root ?? '', home);
  const waiting = useAskingTasks();
  return (
    <NewWorktreeDialog
      isOpen={isOpen}
      onExited={onExited}
      asked={asked}
      repository={root}
      projects={asked === null ? projects : null}
      unusable={isRootKnown && root === null ? t('none') : undefined}
      waiting={waiting}
      onChooseFolder={asked === null ? () => void choose() : undefined}
      showsTasks={false}
      onTask={(task) => void navigate({ to: '/$locale/work-status/', search: { task } })}
      onOutside={(worktree, repository) => void navigate({ to: '/$locale/work-status/' }).then(() => arrivingSession.write({ worktree, repository, isOfOpenFolder: repository === works }))}
    />
  );
}
