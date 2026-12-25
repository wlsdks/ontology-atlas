import { listRecentLocalFsHandles, type LocalFsHandleRecord } from '@/entities/local-fs-handle';
import type { FolderChoice } from '@/shared/contract/projects-folder';
import { folderChoices } from '@/shared/lib/projects-folder/tauri-projects-folder';
import { createTauriVaultHandle } from '@/shared/lib/vault-folder/native-vault/tauri-vault-handle';

import { tauriVaultRecordResolves } from './vault-handle';

const isIn = (place: string, project: string) => place === project || place.startsWith(`${project}${project.includes('\\') ? '\\' : '/'}`);

/** What was found out of each record's place. */
type Places = ReadonlyMap<LocalFsHandleRecord, Awaited<ReturnType<typeof tauriVaultRecordResolves>>>;

/** The choice `record` belongs to, and `record` where its project stands now. */
function memberOf(record: LocalFsHandleRecord, choices: readonly FolderChoice[], places: Places): { choice: FolderChoice; now: LocalFsHandleRecord } | null {
  const root = record.desktopRootPath;
  if (root === undefined) return null;
  const choice = choices.find(({ open }) => open.some((project) => isIn(root, project)));
  if (choice) return { choice, now: record };
  // Something else may stand by now where a project was.
  if (places.get(record) === 'ok') return null;
  for (const one of choices) {
    const move = one.moved.find(({ from }) => isIn(root, from));
    if (!move) continue;
    const place = `${move.to}${root.slice(move.from.length)}`;
    return { choice: one, now: { ...record, desktopRootPath: place, handle: createTauriVaultHandle(place, record.name) } };
  }
  return null;
}

/**
 * `records` with one row for each picked folder of several projects, in place of the rows of its projects: the one opened
 * last stands for it, as opening it brings the others back. One whose place is missing stands for it only where all are, so
 * that a single lost project never makes the folder look lost. `records` is newest first. O(records · open projects).
 */
export function rowsByChoice(records: readonly LocalFsHandleRecord[], choices: readonly FolderChoice[], places: Places): LocalFsHandleRecord[] {
  const of = new Map<FolderChoice, { record: LocalFsHandleRecord; now: LocalFsHandleRecord }[]>();
  const rows: (LocalFsHandleRecord | FolderChoice)[] = [];
  for (const record of records) {
    // The folder itself, opened as one, is a row of its own.
    const member = memberOf(record, choices, places);
    if (member === null) rows.push(record);
    else if (of.has(member.choice)) of.get(member.choice)!.push({ record, now: member.now });
    else {
      of.set(member.choice, [{ record, now: member.now }]);
      rows.push(member.choice);
    }
  }
  const without = choices.filter((one) => !of.has(one));
  return rows.map((one) => {
    if (!('open' in one)) return one;
    const members = of.get(one)!;
    const name = one.folder.split(/[\\/]/).filter(Boolean).at(-1) ?? one.folder;
    const alsoIn = without.filter(({ open }) => members.some(({ now }) => open.some((project) => isIn(now.desktopRootPath!, project)))).map(({ folder }) => folder);
    const { now } = members.find(({ record, now: at }) => at !== record || places.get(record) !== 'missing') ?? members[0]!;
    return { ...now, choice: { folder: one.folder, name, count: one.open.length, alsoIn, records: members.map(({ record }) => record) } };
  });
}

/** The folders Atlas lists, newest first. */
export async function listFolders(): Promise<LocalFsHandleRecord[]> {
  const records = await listRecentLocalFsHandles();
  if (records.length === 0) return records;
  const reply = await folderChoices();
  if (reply.kind !== 'ok' || reply.value.choices.length === 0) return records;
  const { choices } = reply.value;
  const members = rowsByChoice(records, choices, new Map()).flatMap(({ choice }) => choice?.records ?? []);
  return rowsByChoice(records, choices, new Map(await Promise.all(members.map(async (one) => [one, await tauriVaultRecordResolves(one)] as const))));
}

/** The picked folders whose choice goes with a row. */
export const foldersOf = ({ choice }: LocalFsHandleRecord): readonly string[] => (choice ? [choice.folder, ...choice.alsoIn] : []);

/** The stored records a row stands for. */
export const recordsOf = (record: LocalFsHandleRecord): readonly LocalFsHandleRecord[] => record.choice?.records ?? [record];

/** Every place that leaves the list with a row. */
export const pathsOf = (record: LocalFsHandleRecord): string[] => [...foldersOf(record), ...recordsOf(record).flatMap(({ desktopRootPath }) => desktopRootPath ?? [])];
