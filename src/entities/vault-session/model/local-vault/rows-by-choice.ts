import { listRecentLocalFsHandles, type LocalFsHandleRecord } from '@/entities/local-fs-handle';
import type { FolderChoice } from '@/shared/contract/projects-folder';
import { SEVERAL_PROJECTS } from '@/shared/config/several-projects';
import { folderChoices } from '@/shared/lib/projects-folder/tauri-projects-folder';

import { tauriVaultRecordResolves } from './vault-handle';

const isIn = (place: string, project: string) => place === project || place.startsWith(`${project}${project.includes('\\') ? '\\' : '/'}`);

/**
 * `records` with one row for each picked folder of several projects, in place of the rows of its projects: the one opened
 * last stands for it, as opening it brings the others back. One in `missing` stands for it only where all are, so that a
 * single lost project never makes the folder look lost. `records` is newest first. O(records · open projects).
 */
export function rowsByChoice(records: readonly LocalFsHandleRecord[], choices: readonly FolderChoice[], missing: ReadonlySet<LocalFsHandleRecord>): LocalFsHandleRecord[] {
  const has = ({ open }: FolderChoice, root: string) => open.some((project) => isIn(root, project));
  const of = new Map<FolderChoice, LocalFsHandleRecord[]>();
  const rows: (LocalFsHandleRecord | FolderChoice)[] = [];
  for (const record of records) {
    const root = record.desktopRootPath;
    // The folder itself, opened as one, is a row of its own.
    const choice = root === undefined ? undefined : choices.find((one) => has(one, root));
    if (choice === undefined) rows.push(record);
    else if (of.has(choice)) of.get(choice)!.push(record);
    else {
      of.set(choice, [record]);
      rows.push(choice);
    }
  }
  const without = choices.filter((one) => !of.has(one));
  return rows.map((one) => {
    if (!('open' in one)) return one;
    const members = of.get(one)!;
    const name = one.folder.split(/[\\/]/).filter(Boolean).at(-1) ?? one.folder;
    const alsoIn = without.filter((other) => members.some(({ desktopRootPath }) => has(other, desktopRootPath!))).map(({ folder }) => folder);
    return { ...(members.find((record) => !missing.has(record)) ?? members[0]!), choice: { folder: one.folder, name, count: one.open.length, alsoIn, records: members } };
  });
}

/** The folders Atlas lists, newest first. */
export async function listFolders(): Promise<LocalFsHandleRecord[]> {
  const records = await listRecentLocalFsHandles();
  if (!SEVERAL_PROJECTS || records.length === 0) return records;
  const reply = await folderChoices();
  if (reply.kind !== 'ok' || reply.value.choices.length === 0) return records;
  const { choices } = reply.value;
  const members = rowsByChoice(records, choices, new Set()).flatMap(({ choice }) => choice?.records ?? []);
  const places = await Promise.all(members.map(tauriVaultRecordResolves));
  return rowsByChoice(records, choices, new Set(members.filter((_, at) => places[at] === 'missing')));
}

/** The picked folders whose choice goes with a row. */
export const foldersOf = ({ choice }: LocalFsHandleRecord): readonly string[] => (choice ? [choice.folder, ...choice.alsoIn] : []);

/** The stored records a row stands for. */
export const recordsOf = (record: LocalFsHandleRecord): readonly LocalFsHandleRecord[] => record.choice?.records ?? [record];

/** Every place that leaves the list with a row. */
export const pathsOf = (record: LocalFsHandleRecord): string[] => [...foldersOf(record), ...recordsOf(record).flatMap(({ desktopRootPath }) => desktopRootPath ?? [])];
