/**
 * Same shape as `project-source-store.ts`. A malformed file blocks every write: it may be a newer
 * format, and overwriting it would delete someone's connectors. The serializer's refusal of a
 * credential-shaped literal is surfaced, not swallowed.
 */
import {
  ConnectorSecretLiteralError,
  connectorFingerprint,
  type ConnectorRecord,
  deserializeConnectorState,
  serializeConnectorState,
} from './connector-record';
import { retryOnceIfChanged } from '../vault-folder/checked-save';
import { ChangedOnDiskError } from '../vault-folder/native-vault/changed-on-disk';
import { openSharedSidecarFile, type SidecarFile } from '../vault-folder/sidecar-file';
import { VAULT_SIDECAR_DIR } from '../vault-folder/vault-sidecar';

export const CONNECTORS_VAULT_FILE = 'connectors.json';
export const CONNECTORS_RELATIVE_PATH = `${VAULT_SIDECAR_DIR}/${CONNECTORS_VAULT_FILE}`;

export type ConnectorReadResult =
  | {
      status: 'ok';
      connectors: ConnectorRecord[];
      secretLiteralKeys: string[];
    }
  | { status: 'missing'; connectors: []; secretLiteralKeys: [] }
  | { status: 'malformed' | 'unavailable'; connectors: []; secretLiteralKeys: [] };

export type ConnectorWriteResult =
  | { status: 'saved'; connectors: ConnectorRecord[] }
  | {
      /** The variables that would have been written in plain text — never their values. */
      status: 'blocked_secret';
      connectors: ConnectorRecord[];
      keys: string[];
    }
  | {
      status: 'blocked_malformed' | 'blocked_unavailable' | 'write_failed' | 'conflict' | 'cancelled';
      connectors: ConnectorRecord[];
    };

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

export function createConnectorStore(medium: SidecarFile): ConnectorStore {
  let queue: Promise<unknown> = Promise.resolve();
  const enqueue = <T,>(job: () => Promise<T>): Promise<T> => {
    // The next job runs after this one settles either way; its caller holds its failure.
    const run = queue.then(job, job);
    queue = run;
    return run;
  };

  const readCurrent = async (): Promise<ConnectorReadResult> => {
    let text: string | null;
    try {
      text = await medium.read();
    } catch {
      return { status: 'unavailable', connectors: [], secretLiteralKeys: [] };
    }
    if (text === null) return { status: 'missing', connectors: [], secretLiteralKeys: [] };
    const parsed = deserializeConnectorState(text);
    if (parsed.malformed) return { status: 'malformed', connectors: [], secretLiteralKeys: [] };
    return {
      status: 'ok',
      connectors: parsed.connectors,
      secretLiteralKeys: parsed.secretLiteralKeys,
    };
  };

  const commit = async (
    current: ConnectorReadResult,
    connectors: ConnectorRecord[],
  ): Promise<ConnectorWriteResult> => {
    if (current.status === 'malformed') {
      return { status: 'blocked_malformed', connectors: [] };
    }
    if (current.status === 'unavailable') {
      return { status: 'blocked_unavailable', connectors: [] };
    }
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
      await medium.write(text);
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
      const current = await readCurrent();
      return commit(current, change(current.connectors));
    });

  return {
    read: () => enqueue(readCurrent),
    guardSetup: (record, expected, activate, isCurrent) => enqueueChange(async () => {
      if (!isCurrent()) return { status: 'cancelled', connectors: [] };
      const current = await readCurrent();
      if (!isCurrent()) return { status: 'cancelled', connectors: current.connectors };
      if (current.status === 'malformed' || current.status === 'unavailable') {
        return { status: current.status === 'malformed' ? 'blocked_malformed' : 'blocked_unavailable', connectors: [] };
      }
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

/**
 * The store backed by the vault folder itself — the one both surfaces use, because both hold the
 * same directory handle. A missing file is an empty starting state; any other read failure stays a
 * failure, so an unreadable file is never overwritten as though it had vanished.
 */
export function createVaultFileConnectorStore(
  handle: FileSystemDirectoryHandle,
): ConnectorStore {
  return createConnectorStore(openSharedSidecarFile(handle, CONNECTORS_VAULT_FILE));
}
