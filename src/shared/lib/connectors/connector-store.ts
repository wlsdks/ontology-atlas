/**
 * The servers a person attached, as Rust tells the file (`src-tauri/crates/vault-records/src/connectors.rs`),
 * and the page's changes of it until the acts of Rust make them. A file that is not told as ready
 * blocks every write: a newer Atlas may have written it, and overwriting it would delete someone's
 * connectors. The serializer's refusal of a credential-shaped literal is surfaced, not swallowed.
 */
import type { Connector, ConnectorsFile, ConnectorVariable } from '@/shared/contract/vault';

import {
  ConnectorSecretLiteralError,
  connectorFingerprint,
  type ConnectorRecord,
  type ConnectorValueEntry,
  serializeConnectorState,
} from './connector-record';
import { retryOnceIfChanged } from '../vault-folder/checked-save';
import { ChangedOnDiskError } from '../vault-folder/native-vault/changed-on-disk';
import { openSharedSidecarFile, type SidecarFile } from '../vault-folder/sidecar-file';
import { toldRecord, type Untold } from '../vault-folder/told-record';
import { VAULT_SIDECAR_DIR } from '../vault-folder/vault-sidecar';

export const CONNECTORS_VAULT_FILE = 'connectors.json';
export const CONNECTORS_RELATIVE_PATH = `${VAULT_SIDECAR_DIR}/${CONNECTORS_VAULT_FILE}`;

type ToldConnectors = ConnectorsFile | Untold;
type UntoldCode = Untold['code'];

/** The file in the open folder: `told` is what it says, and `file` its bytes, which only a write compares. */
export interface ConnectorsMedium {
  told(): Promise<ToldConnectors>;
  file: SidecarFile;
}

export type ConnectorReadResult =
  | {
      status: 'ok';
      connectors: ConnectorRecord[];
      secretLiteralKeys: string[];
    }
  | { status: 'missing' | 'malformed' | 'newer'; connectors: []; secretLiteralKeys: [] }
  /** Not known what the file holds; `code` has the sentence that says why. */
  | { status: 'unavailable'; code: UntoldCode; connectors: []; secretLiteralKeys: [] };

export type ConnectorWriteResult =
  | { status: 'saved'; connectors: ConnectorRecord[] }
  | {
      /** The variables that would have been written in plain text — never their values. */
      status: 'blocked_secret';
      connectors: ConnectorRecord[];
      keys: string[];
    }
  | {
      status: 'blocked_malformed' | 'blocked_newer' | 'write_failed' | 'conflict' | 'cancelled';
      connectors: ConnectorRecord[];
    }
  | { status: 'blocked_unavailable'; code: UntoldCode; connectors: ConnectorRecord[] };

export interface ConnectorStore {
  read(): Promise<ConnectorReadResult>;
  save(connectors: ConnectorRecord[]): Promise<ConnectorWriteResult>;
  /** Turn one connector on or off, re-reading first so a concurrent edit is not lost. */
  setEnabled(id: string, enabled: boolean): Promise<ConnectorWriteResult>;
  upsert(connector: ConnectorRecord): Promise<ConnectorWriteResult>;
  remove(id: string): Promise<ConnectorWriteResult>;
  /** Library setup only: compare the exact prior row and sibling names inside the queue. */
  guardSetup(record: ConnectorRecord, expected: ConnectorRecord | null, activate: boolean,
    isCurrent: () => boolean): Promise<ConnectorWriteResult>;
}

const emptyRead = (): { connectors: []; secretLiteralKeys: [] } => ({ connectors: [], secretLiteralKeys: [] });

function entryOf({ name, secretRef, value, hasPlainSecret }: ConnectorVariable): ConnectorValueEntry {
  return {
    name,
    ...(secretRef === null ? {} : { secretRef }),
    ...(value === null ? {} : { value }),
    ...(hasPlainSecret ? { secretLiteral: true } : {}),
  };
}

function recordOf({ command, url, origin, env, headers, ...told }: Connector): ConnectorRecord {
  return {
    ...told,
    ...(command === null ? {} : { command }),
    ...(url === null ? {} : { url }),
    ...(origin === null ? {} : { origin }),
    env: env.map(entryOf),
    headers: headers.map(entryOf),
  };
}

function readResultOf(told: ToldConnectors): ConnectorReadResult {
  switch (told.kind) {
    case 'ready':
      return {
        status: 'ok',
        connectors: told.connectors.map(recordOf),
        secretLiteralKeys: told.connectors.flatMap(({ name, env, headers }) =>
          [...env, ...headers].filter((entry) => entry.hasPlainSecret).map((entry) => `${name}.${entry.name}`)),
      };
    case 'absent':
      return { status: 'missing', ...emptyRead() };
    case 'newer':
      return { status: 'newer', ...emptyRead() };
    case 'damaged':
      return { status: 'malformed', ...emptyRead() };
    default:
      return { status: 'unavailable', code: told.code, ...emptyRead() };
  }
}

/** Why a file that was read so is not written, or `null` when it may be. */
function blocked(read: ConnectorReadResult): ConnectorWriteResult | null {
  switch (read.status) {
    case 'malformed':
      return { status: 'blocked_malformed', connectors: [] };
    case 'newer':
      return { status: 'blocked_newer', connectors: [] };
    case 'unavailable':
      return { status: 'blocked_unavailable', code: read.code, connectors: [] };
    default:
      return null;
  }
}

export function createConnectorStore({ told, file }: ConnectorsMedium): ConnectorStore {
  let queue: Promise<unknown> = Promise.resolve();
  const enqueue = <T,>(job: () => Promise<T>): Promise<T> => {
    // The next job runs after this one settles either way; its caller holds its failure.
    const run = queue.then(job, job);
    queue = run;
    return run;
  };

  const readCurrent = async (): Promise<ConnectorReadResult> => readResultOf(await told());

  /** The bytes first: a write replaces only them, so one made from what was told later meets a change between the two. */
  const readForChange = async (): Promise<ConnectorReadResult> => {
    try {
      await file.read();
    } catch {
      return { status: 'unavailable', code: 'vault-record-unreadable', ...emptyRead() };
    }
    return readCurrent();
  };

  const commit = async (
    current: ConnectorReadResult,
    connectors: ConnectorRecord[],
  ): Promise<ConnectorWriteResult> => {
    const block = blocked(current);
    if (block) return block;
    let text: string;
    try {
      text = serializeConnectorState({ connectors });
    } catch (error) {
      if (error instanceof ConnectorSecretLiteralError) {
        return {
          status: 'blocked_secret',
          connectors: current.connectors,
          keys: error.keys,
        };
      }
      throw error;
    }
    try {
      await file.write(text);
    } catch (error) {
      if (error instanceof ChangedOnDiskError) throw error;
      return { status: 'write_failed', connectors: current.connectors };
    }
    return { status: 'saved', connectors };
  };

  /**
   * Read, transform, write, all inside one queue slot, so no write of this copy lands between the
   * two. When another program's did, the change is made once more over what it wrote.
   */
  const enqueueChange = <T,>(change: () => Promise<T>): Promise<T | ConnectorWriteResult> =>
    enqueue(async () => {
      try {
        return await retryOnceIfChanged(change);
      } catch (error) {
        if (!(error instanceof ChangedOnDiskError)) throw error;
        return { status: 'write_failed', connectors: (await readCurrent()).connectors };
      }
    });

  const mutate = (
    change: (current: ConnectorRecord[]) => ConnectorRecord[],
  ): Promise<ConnectorWriteResult> =>
    enqueueChange(async () => {
      const current = await readForChange();
      return commit(current, change(current.connectors));
    });

  return {
    read: () => enqueue(readCurrent),
    guardSetup: (record, expected, activate, isCurrent) => enqueueChange(async () => {
      if (!isCurrent()) return { status: 'cancelled', connectors: [] };
      const current = await readForChange();
      if (!isCurrent()) return { status: 'cancelled', connectors: current.connectors };
      const block = blocked(current);
      if (block) return block;
      const matching = current.connectors.filter((c) => c.id === record.id);
      const row = matching[0];
      const collision = current.connectors.some((c) => c.id !== record.id && c.name.trim() === record.name.trim());
      if (matching.length !== (expected ? 1 : 0) || collision || (expected ? !row || row.enabled !== expected.enabled ||
        row.origin !== expected.origin || connectorFingerprint(row) !== connectorFingerprint(expected) : row !== undefined)) {
        return { status: 'conflict', connectors: current.connectors };
      }
      const next = row ? { ...row, enabled: activate ? true : row.enabled } : { ...record, enabled: false };
      if (row && row.enabled === next.enabled) return { status: 'saved', connectors: current.connectors };
      return commit(current, row ? current.connectors.map((c) => c.id === row.id ? next : c) : [...current.connectors, next]);
    }),
    save: (connectors) => mutate(() => connectors),
    setEnabled: (id, enabled) =>
      mutate((current) =>
        current.map((connector) =>
          connector.id === id ? { ...connector, enabled } : connector,
        ),
      ),
    upsert: (connector) =>
      mutate((current) =>
        current.some((candidate) => candidate.id === connector.id)
          ? current.map((candidate) => (candidate.id === connector.id ? connector : candidate))
          : [...current, connector],
      ),
    remove: (id) => mutate((current) => current.filter((connector) => connector.id !== id)),
  };
}

/** The store of the open folder's own file. */
export function createVaultFileConnectorStore(
  handle: FileSystemDirectoryHandle,
): ConnectorStore {
  return createConnectorStore({
    told: () => toldRecord('vault_connectors', handle),
    file: openSharedSidecarFile(handle, CONNECTORS_VAULT_FILE),
  });
}
