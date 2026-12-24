import type { changeTauriConnectors } from '@/shared/lib/vault-folder/native-vault/tauri-connectors-change';
import type { toldRecord } from '@/shared/lib/vault-folder/told-record';
import { changeAnswer } from './connectors-change-answer';
import type { ConnectorsMedium } from '@/shared/lib/connectors/connector-store';

import { RECORD_FILES, recordAnswer } from '../../scripts/design/look/source-text-program.mjs';

const CONNECTORS = RECORD_FILES.vault_connectors;

const toldOf = (text: string | null | undefined) => recordAnswer('vault_connectors', text) as ReturnType<ConnectorsMedium['told']>;

/** The connectors file as a text a test holds, `null` for none, told by the app's own Rust code. */
export const connectorsText = (read: () => string | null, write: (text: string) => Promise<void> | void): ConnectorsMedium => ({
  folder: () => null,
  told: () => toldOf(read()),
  change: (asked) => changeAnswer(asked, read, write),
});

const heldBy = new WeakMap<object, { files: Map<string, string>; writes: string[]; turn: Promise<void> }>();

/** `told-record` for a folder of `fakeConnectorsVault`, which has no path to ask the app with. */
export const toldFromFakeVault = {
  toldRecord: ((_, handle) => toldOf(heldBy.get(handle)?.files.get(CONNECTORS))) as typeof toldRecord,
};

/** `tauri-connectors-change` for the same folder. */
export const changedInFakeVault = {
  CONNECTORS_RELATIVE_PATH: CONNECTORS,
  changeTauriConnectors: (async (handle, asked) => {
    const { files, writes, turn } = heldBy.get(handle)!;
    await turn;
    return changeAnswer(asked, () => files.get(CONNECTORS) ?? null, (text) => {
      files.set(CONNECTORS, text);
      writes.push(text);
    });
  }) as typeof changeTauriConnectors,
};

/** A folder held in memory with the connectors file in it, for the page's real store. */
export function fakeConnectorsVault(seed?: string, rootPath?: string) {
  const files = new Map<string, string>(seed === undefined ? [] : [[CONNECTORS, seed]]);
  /** Every text the connectors file was given, in order. */
  const writes: string[] = [];
  const handle = { ...(rootPath ? { rootPath } : {}) } as unknown as FileSystemDirectoryHandle;
  const held = { files, writes, turn: Promise.resolve() };
  heldBy.set(handle, held);
  /** Changes asked from now on wait until the returned function is called. */
  const hold = () => {
    let go!: () => void;
    held.turn = new Promise((resolve) => { go = resolve; });
    return () => go();
  };
  return { handle, files, writes, hold };
}
