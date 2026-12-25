import type { ProjectsChange, ProjectsFolderActs } from '@/shared/contract/projects-folder';

import { offerAndPress } from '../atlas-client/act';
import { call } from '../atlas-client/call';
import { vaultRootRejectionReason } from '../vault-folder/native-vault/tauri-vault-location';
import { getTauriInvoke } from '../vault-folder/native-vault/tauri-vault-runtime';

declare module '@/shared/lib/atlas-client/call' {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- the map joins the others whole
  interface Acts extends ProjectsFolderActs {}
}

/** What a pick led to, without anything opened: the folder looked through, or why it may not be. */
export type PickedProjects =
  | {
      folder: string;
      /** Its projects were chosen before and are open again, so no question is due. */
      isOpen: boolean;
    }
  /** The reason of `vault-root-rejected:<reason>`; `null` where Atlas gave none. */
  | { barred: string | null };

/** Has the person pick a folder, which grants nothing. `null` where they chose none, or outside the app. */
export async function pickProjectsFolder(dialogTitle: string): Promise<PickedProjects | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  try {
    const folder = await invoke<string | null>('projects_folder_pick', { dialogTitle });
    if (folder === null) return null;
    const reply = await projectsOpened(0);
    return { folder, isOpen: reply.kind === 'ok' && reply.value.opened?.folder === folder };
  } catch (error) {
    return { barred: vaultRootRejectionReason(error) };
  }
}

/** Has the person show a project the look did not find; its path in the list. */
export async function addProjectByHand(dialogTitle: string): Promise<string | null> {
  const invoke = getTauriInvoke();
  return invoke ? invoke<string | null>('projects_folder_add', { dialogTitle }) : null;
}

/** Has the person show where the lost project at `path` stands now. `false` where they chose nothing. */
export async function findProject(path: string, dialogTitle: string): Promise<boolean> {
  return (await getTauriInvoke()?.<boolean>('projects_folder_find', { path, dialogTitle })) ?? false;
}

/** Shows the page of the system's settings where a person allows Atlas a folder. */
export async function showFolderSettings(): Promise<void> {
  await getTauriInvoke()?.('projects_folder_show_settings');
}

export const seeFolder = (after: number) => call('projects_folder_seen', { after });
export const stopLooking = () => call('projects_folder_stop', {});
export const lookAgain = () => call('projects_folder_look_again', {});
/** Lets Atlas open what the look told as one, and says which folder that is. */
export const allowAsOne = () => call('projects_folder_as_one', {});
/** Opens the projects that were chosen together with the one at `inFront`, on a thread of Atlas's own. */
export const reopenProjectsOf = (inFront: string) => call('projects_folder_reopen', { inFront });
/** Looks through the folder that is open, for the person to choose from it anew. */
export const lookForChoosing = () => call('projects_folder_choose', {});
/** The map of one open project, drawn small. */
export const smallMapOf = (path: string) => call('projects_folder_map', { path });
/** Every folder of several projects, with those that open together. */
export const folderChoices = () => call('projects_folder_choices', {});
export const projectsOpened = (after: number) => call('projects_folder_opened', { after });

/** Opens or closes projects of the folder, and keeps the choice. */
export const changeProjects = (change: ProjectsChange) => offerAndPress('projects_folder_change', { change });
