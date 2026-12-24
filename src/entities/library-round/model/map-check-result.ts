import type { FindingRule, FinishedCheck, FinishedCheckRead } from '@/shared/contract/vault';
import { call } from '@/shared/lib/atlas-client/call';
import type { MapCheckFinding, MapCheckRule } from '@/shared/lib/automations/tauri-map-check';
import { writeAppRecord } from '@/shared/lib/vault-folder/checked-save';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { openVaultSidecar } from '@/shared/lib/vault-folder/vault-sidecar';

/**
 * `.ontology-atlas/map-check-result.json`: the last finished map check, the one the next check's
 * "new" is measured from. Rust reads it (`src-tauri/crates/vault-records/src/finished_check.rs`) as
 * untrusted input, for it arrives with a folder like any other file.
 */

const MAP_CHECK_RESULT_FILE = 'map-check-result.json';
export const MAP_CHECK_RESULT_PATH = `.ontology-atlas/${MAP_CHECK_RESULT_FILE}`;
/** As many as Rust reads back. */
export const MAX_KEPT_FINDINGS = 5_000;

/** The rules as the check and its file name them, by the words Rust tells them in. */
const RULE_TOLD_AS = {
  'code-changed': 'codeChanged',
  'cited-file-gone': 'citedFileGone',
  'names-gone-file': 'namesGoneFile',
  'description-behind': 'descriptionBehind',
} as const satisfies Record<FindingRule, MapCheckRule>;

export interface KeptMapCheckFinding extends MapCheckFinding {
  isNew: boolean;
}

export type FinishedMapCheck = Omit<FinishedCheck, 'findings'> & { findings: KeptMapCheckFinding[] };

export type MapCheckReading =
  | { status: 'none' }
  | { status: 'unreadable' }
  /** A newer Atlas wrote it: this one neither reads it nor replaces it. */
  | { status: 'newer' }
  | { status: 'ok'; check: FinishedMapCheck };

export function mapCheckReadingOf(told: FinishedCheckRead): MapCheckReading {
  switch (told.kind) {
    case 'absent':
      return { status: 'none' };
    case 'newer':
      return { status: 'newer' };
    case 'damaged':
      return { status: 'unreadable' };
    case 'finished': {
      const findings = told.check.findings.map(({ rule, changedAt, ...finding }) => ({ ...finding, rule: RULE_TOLD_AS[rule], date: changedAt }));
      return { status: 'ok', check: { ...told.check, findings } };
    }
  }
}

export const finishedMapCheckText = (check: FinishedMapCheck) => `${JSON.stringify({ v: 1, ...check })}\n`;

export interface FinishedMapCheckFile {
  /** Never throws: a file the system refuses reads as unreadable. */
  read(): Promise<MapCheckReading>;
  /** The copy of the app that finishes later replaces the other's. Refused over a newer Atlas's file. */
  replace(check: FinishedMapCheck): Promise<void>;
}

export function openFinishedMapCheckFile(handle: FileSystemDirectoryHandle): FinishedMapCheckFile {
  return {
    read: async () => {
      const vaultPath = getTauriVaultRootPath(handle);
      if (!vaultPath) return { status: 'none' };
      const reply = await call('vault_finished_check', { vaultPath });
      return reply.kind === 'ok' ? mapCheckReadingOf(reply.value) : { status: 'unreadable' };
    },
    replace: async (check) => writeAppRecord(await openVaultSidecar(handle, { create: true }), MAP_CHECK_RESULT_FILE, finishedMapCheckText(check)),
  };
}
