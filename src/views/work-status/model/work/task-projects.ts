import { useMemo } from 'react';

import { useLocalVaultState } from '@/entities/vault-session';
import { namesApart, projectAround, standsIn, useIsOverAllProjects, useOpenChoice } from '@/features/projects-folder';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { folderName } from '@/shared/lib/work-status/work-tracks';

/** A project a task can start in. */
export interface TaskProject {
  path: string;
  name: string;
}

/** The projects that are open together. */
export interface TaskProjects {
  /** Those whose folder is there. */
  open: readonly TaskProject[];
  /** The one a new task is meant for before the person says so; `null` where they come from all of them. */
  meant: string | null;
  /** What the project of a repository is called: its open one, the first of several in it, else its folder. */
  nameOf: (repository: string) => string;
}

/** `null` where one project is open, as no other could be meant. `repository` is the one this screen reads, which may be another than the project in front. */
export function useTaskProjects(repository: string): TaskProjects | null {
  const opened = useOpenChoice();
  const { handle } = useLocalVaultState('handle');
  const inFront = (handle && getTauriVaultRootPath(handle)) ?? null;
  const isOverAll = useIsOverAllProjects();
  return useMemo(() => {
    if (opened === null || opened.projects.length < 2) return null;
    const names = namesApart(opened.projects);
    const open = opened.projects.filter(({ isGone }) => !isGone).map(({ path }) => ({ path, name: names.get(path)! }));
    const front = projectAround(opened, inFront) ?? projectAround(opened, repository);
    return {
      open,
      meant: isOverAll || front === null || front.isGone ? null : front.path,
      nameOf: (of) => {
        const inside = opened.projects.find(({ path }) => standsIn(path, of));
        return names.get(of) ?? (inside ? names.get(inside.path)! : folderName(of));
      },
    };
  }, [opened, isOverAll, inFront, repository]);
}
