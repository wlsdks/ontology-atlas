import { getTauriInvoke } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

import type { AutomationListing, FolderKind, ListedAutomation } from './automation-listing';

/**
 * The automation commands (`src-tauri/crates/automations/src/commands.rs`). Outside the installed app there is no
 * folder to read: each read answers `null` and the add refuses.
 */

/** Every `automations/<name>.md` of the granted folder at `rootPath`, judged for a folder of `kind`. */
export async function listAutomations(rootPath: string, kind: FolderKind): Promise<AutomationListing | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<AutomationListing>('list_automations', { rootPath, folderKind: kind });
}

/**
 * The ready-made automations of a folder of `kind`, judged, the one that fits a new folder first,
 * worded for the app's `locale`: Rust holds Korean files and English ones for every other locale.
 */
export async function readyMadeAutomations(kind: FolderKind, locale: string): Promise<ListedAutomation[] | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<ListedAutomation[]>('ready_made_automations', { folderKind: kind, locale });
}

/** The add was refused because the folder already holds a file of that name, kept as it is. */
export const AUTOMATION_ALREADY_THERE = 'automation-already-there';

/**
 * Adds the ready-made automation `name` to the organization folder at `rootPath` as
 * `automations/<name>.md`, worded for the app's `locale`. Rust holds the text; the page sends only
 * the name and the locale.
 */
export async function addReadyMadeAutomation(rootPath: string, name: string, locale: string): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) throw new Error('no-app-runtime');
  await invoke<null>('add_ready_made_automation', { rootPath, name, locale });
}
