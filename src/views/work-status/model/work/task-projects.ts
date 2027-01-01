import { useMemo } from 'react';

import { useLocalVaultState } from '@/entities/vault-session';
import { namesApart, projectAround, standsIn, useIsOverAllProjects, useOpenChoice } from '@/features/projects-folder';
import type { OpenProject } from '@/shared/contract/projects-folder';
import { openedProjectOf, projectAroundMap } from '@/shared/lib/vault-folder/project-vault-dir';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { folderName } from '@/shared/lib/work-status/work-tracks';

import { addedProjects, isSameProject } from './added-projects';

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

const aloneAt = (path: string): OpenProject => ({ path, name: folderName(path), above: folderName(path.slice(0, -folderName(path).length - 1)), isGone: false });

/** The project that `home` is or is the map of: where it stands in the repository on show, that one, and without a repository the project the person opened. */
const projectOfHome = (home: string, repository: string): string =>
  repository !== '' && standsIn(home, repository) ? (repository === home ? openedProjectOf(home) : null) ?? repository : projectAroundMap(home) ?? home;

/** Those that are open and those the person added; `null` where there is one, as no other could be meant. `repository` is the one this screen reads, which may be another than the project in front; `home` is that one's own. */
export function useTaskProjects(repository: string, home: string | null): TaskProjects | null {
  const opened = useOpenChoice();
  const { handle } = useLocalVaultState('handle');
  const inFront = (handle && getTauriVaultRootPath(handle)) ?? null;
  const isOverAll = useIsOverAllProjects();
  const added = addedProjects.use();
  return useMemo(() => {
    const own = home === null ? null : projectOfHome(home, repository);
    const isListed = own !== null && [own, ...added].some((path) => isSameProject(path, repository));
    const alone = [own, isListed ? null : repository].filter((path) => path !== null && path !== '') as string[];
    const several = opened?.projects ?? [];
    // A folder opened by itself after several were opened together is open beside them.
    const isApart = own !== null && !several.some(({ path }) => isSameProject(path, own));
    const together = several.length === 0 ? alone.map(aloneAt) : [...several, ...(isApart ? [aloneAt(own)] : [])];
    const beside = added.filter((path) => !together.some((one) => isSameProject(one.path, path)));
    if (beside.length === 0 && together.length < 2) return null;
    const projects = [...together, ...beside.map(aloneAt)];
    const names = namesApart(projects);
    const open = projects.filter(({ isGone }) => !isGone).map(({ path }) => ({ path, name: names.get(path)! }));
    const front = projectAround({ projects }, inFront) ?? projectAround({ projects }, own) ?? projectAround({ projects }, repository);
    return {
      open,
      meant: isOverAll || front === null || front.isGone ? null : front.path,
      nameOf: (of) => {
        const inside = projects.find(({ path }) => standsIn(path, of));
        return names.get(of) ?? (inside ? names.get(inside.path)! : folderName(of));
      },
    };
  }, [opened, isOverAll, inFront, repository, home, added]);
}
