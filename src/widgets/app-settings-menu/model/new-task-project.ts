import { useEffect, useMemo, useSyncExternalStore } from 'react';

import { useLocalVaultState } from '@/entities/vault-session';
import { useBoundCodeFolder } from '@/features/harness-report';
import { namesApart, projectAround, useOpenChoice } from '@/features/projects-folder';
import { notifyPreferenceChange, subscribeToPreferenceChange } from '@/shared/lib/preferences/preference-storage/preference-change-event';
import { projectOnWork, useNewTaskChoices } from '@/shared/lib/started-work/new-task-choices';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { firstMapSource } from '@/shared/lib/vault-folder/project-vault-dir';
import { folderName } from '@/shared/lib/work-status/work-tracks';

export interface SettingsProject {
  path: string;
  name: string;
}

export interface NewTaskProjects {
  /** Those a person can choose from; `null` until it is known which are open. */
  open: readonly SettingsProject[] | null;
  /** The one whose values Settings shows, counts as changed and puts back. No other project's are touched. */
  shown: SettingsProject | null;
  /** The only one is the open folder itself, which may be in no repository at all. */
  isOpenFolder: boolean;
}

const NONE_YET: NewTaskProjects = { open: null, shown: null, isOpenFolder: false };
let here = NONE_YET;

export const newTaskProjects = (): NewTaskProjects => here;
const serverProjects = () => NONE_YET;
export const useShownProjects = (): NewTaskProjects => useSyncExternalStore(subscribeToPreferenceChange, newTaskProjects, serverProjects);

function tell(next: NewTaskProjects) {
  here = next;
  notifyPreferenceChange();
}

export function showProject(path: string): void {
  const shown = here.open?.find((project) => project.path === path);
  if (shown) tell({ ...here, shown });
}

/**
 * Followed while the sheet is open: finds the projects a task could start in, begins with the one open in
 * Work, and asks once what is kept for the one shown.
 */
export function useFollowNewTaskProjects(): void {
  const opened = useOpenChoice();
  const { handle } = useLocalVaultState('handle');
  const openFolder = (handle && getTauriVaultRootPath(handle)) ?? null;
  const several = opened !== null && opened.projects.length > 1 ? opened : null;
  const around = projectAround(several, openFolder);
  const { root, goneProject, settled } = useBoundCodeFolder(around === null);

  const found = useMemo((): NewTaskProjects => {
    const work = projectOnWork();
    const before = work?.openFolder === openFolder ? work : null;
    const path = root ?? (goneProject === null ? openFolder : null);
    const byItself = before ?? (path === null ? null : { path, name: folderName(root ?? firstMapSource(path)) });
    if (!before && !around && !settled) return NONE_YET;
    if (several) {
      // A folder opened by itself after several were opened together is open beside them.
      const apart = byItself !== null && !around && !projectAround(several, byItself.path) ? byItself : null;
      const names = namesApart(several.projects);
      const together = several.projects.filter(({ isGone }) => !isGone).map(({ path: at }) => ({ path: at, name: names.get(at)! }));
      const open = apart ? [...together, { path: apart.path, name: apart.name }] : together;
      const first = before?.path ?? around?.path ?? byItself?.path;
      return { open, shown: open.find(({ path: at }) => at === first) ?? open[0] ?? null, isOpenFolder: false };
    }
    if (before) return { open: [before], shown: before, isOpenFolder: false };
    return { open: byItself ? [byItself] : [], shown: byItself, isOpenFolder: root === null };
  }, [several, around, openFolder, root, goneProject, settled]);

  useEffect(() => {
    // The one a person chose in the sheet stays while it is open, however often the projects are told anew.
    const chosen = found.open?.find(({ path }) => path === here.shown?.path);
    tell(chosen ? { ...found, shown: chosen } : found);
  }, [found]);
  useEffect(() => () => tell(NONE_YET), []);
  useNewTaskChoices(useShownProjects().shown?.path ?? null);
}
