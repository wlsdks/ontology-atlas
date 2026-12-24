import { useCallback, useEffect, useMemo, useLayoutEffect, useState } from 'react';

import { connectorFingerprint, type ConnectorRecord } from '@/shared/lib/connectors/connector-record';
import {
  type ConnectorReadResult,
  type ConnectorStore,
  type ConnectorWriteResult,
  createVaultFileConnectorStore,
} from '@/shared/lib/connectors/connector-store';
import { forgetApproval, readMachineApprovals, recordApproval, useMachineApprovals } from '@/shared/lib/connectors/machine-approvals';
import { createConnectorSetup, type ConnectorSetup } from '@/shared/lib/connectors/connector-setup';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

/** The file is the source of truth: each change is made by Rust on the version it re-read (`connector-store.ts`) and its answer updates the screen, since an optimistic copy could disagree with a folder edited elsewhere. Keychain tokens and agent spawning stay app-only. */
export interface VaultConnectorsState {
  /**
   * `unavailable` is no open folder. `malformed`, `newer` and `unreadable` block writing, so the
   * screen must say so rather than show an empty list; `unreadableCode` has the last one's sentence.
   */
  status: 'loading' | 'unavailable' | Loaded['status'];
  unreadableCode: string | null;
  setup: ConnectorSetup | null;
  connectors: ConnectorRecord[];
  /** `<connector>.<variable>` for each plaintext credential the file still holds. */
  secretLiteralKeys: string[];
  /** Null on the web, where nothing attaches, so nothing is asked. */
  vaultRoot: string | null;
  allowedHere: (connector: ConnectorRecord) => boolean;
  isOnHere: (connector: ConnectorRecord) => boolean;
  waitingHere: ReadonlySet<string>;
  changedSinceAllowed: ReadonlySet<string>;
  allowHere: (id: string) => boolean;
  reload: () => Promise<void>;
  setEnabled: (id: string, enabled: boolean) => Promise<ConnectorWriteResult | null>;
  upsert: (
    connector: ConnectorRecord,
    options?: { allowHere?: boolean },
  ) => Promise<ConnectorWriteResult | null>;
  remove: (id: string) => Promise<ConnectorWriteResult | null>;
}

/** Stable, so a consumer memoising on `connectors` does not rebuild its session descriptor. */
const NONE: ConnectorRecord[] = [];
const NO_KEYS: string[] = [];
const NO_IDS: ReadonlySet<string> = new Set();

interface Loaded {
  store: ConnectorStore;
  status: 'ready' | 'malformed' | 'newer' | 'unreadable';
  unreadableCode: string | null;
  connectors: ConnectorRecord[];
  secretLiteralKeys: string[];
}

/** What a read, or a write that read first, says of the file. */
function standingOf(result: ConnectorReadResult | ConnectorWriteResult): Pick<Loaded, 'status' | 'unreadableCode'> {
  switch (result.status) {
    case 'malformed':
    case 'blocked_malformed':
      return { status: 'malformed', unreadableCode: null };
    case 'newer':
    case 'blocked_newer':
      return { status: 'newer', unreadableCode: null };
    case 'unavailable':
    case 'blocked_unavailable':
      return { status: 'unreadable', unreadableCode: result.code };
    default:
      return { status: 'ready', unreadableCode: null };
  }
}

function toLoaded(store: ConnectorStore, result: ConnectorReadResult): Loaded {
  return {
    store,
    ...standingOf(result),
    connectors: [...result.connectors],
    secretLiteralKeys: [...result.secretLiteralKeys],
  };
}

function createSetupLifetime(identity: object) {
  let active = false;
  return {
    identity,
    activate: () => { active = true; },
    deactivate: () => { active = false; },
    isCurrent: () => active,
  };
}

export function useVaultConnectors(
  handle: FileSystemDirectoryHandle | null | undefined,
): VaultConnectorsState {
  const store: ConnectorStore | null = useMemo(
    () => (handle ? createVaultFileConnectorStore(handle) : null),
    [handle],
  );
  const vaultRoot = handle ? (getTauriVaultRootPath(handle) ?? null) : null;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const session = useMemo(() => createSetupLifetime({ store, vaultRoot }), [store, vaultRoot]);
  useLayoutEffect(() => {
    session.activate();
    return session.deactivate;
  }, [session]);
  const setup = useMemo(() => store && vaultRoot ? createConnectorSetup(store, {
    leaseIdentity: handle!,
    current: session.isCurrent,
    approved: (record) => readMachineApprovals().approves('connector', vaultRoot, record.id, connectorFingerprint(record)),
    approve: (record) => recordApproval('connector', vaultRoot, record.id, connectorFingerprint(record)),
  }) : null, [store, vaultRoot, session, handle]);


  useEffect(() => {
    if (!store) return;
    let cancelled = false;
    void store.read().then((result) => {
      if (!cancelled) setLoaded(toLoaded(store, result));
    });
    return () => {
      cancelled = true;
    };
  }, [store]);

  const reload = useCallback(async () => {
    if (!store) return;
    setLoaded(toLoaded(store, await store.read()));
  }, [store]);

  const run = useCallback(
    async (job: (store: ConnectorStore) => Promise<ConnectorWriteResult>) => {
      if (!store) return null;
      const result = await job(store);
      // A refused write changes only the status, so the reason sits beside a list that is still
      // true.
      setLoaded((previous) => ({
        store,
        ...standingOf(result),
        connectors: [...result.connectors],
        secretLiteralKeys:
          result.status === 'saved' ? result.secretLiteralKeys
          : previous?.store === store ? previous.secretLiteralKeys
          : [],
      }));
      return result;
    },
    [store],
  );

  // Only this folder's answer; before the first read, and after the folder changes, the state
  // is loading, not the previous vault's list.
  const current = loaded && loaded.store === store ? loaded : null;
  const connectors = current?.connectors ?? NONE;

  const approvals = useMachineApprovals();
  const allowedHere = useCallback(
    (connector: ConnectorRecord) =>
      approvals.approves('connector', vaultRoot, connector.id, connectorFingerprint(connector)),
    [approvals, vaultRoot],
  );
  const isOnHere = useCallback(
    (connector: ConnectorRecord) =>
      vaultRoot === null ? connector.enabled : connector.enabled && allowedHere(connector),
    [allowedHere, vaultRoot],
  );
  const waitingHere = useMemo(() => {
    if (vaultRoot === null) return NO_IDS;
    const ids = connectors
      .filter((connector) => connector.enabled && !allowedHere(connector))
      .map((connector) => connector.id);
    return ids.length > 0 ? new Set(ids) : NO_IDS;
  }, [allowedHere, connectors, vaultRoot]);
  const changedSinceAllowed = useMemo(() => {
    const ids = [...waitingHere].filter((id) => approvals.allowed('connector', vaultRoot, id) !== null);
    return ids.length > 0 ? new Set(ids) : NO_IDS;
  }, [approvals, vaultRoot, waitingHere]);

  // A press consents to the record as the screen shows it.
  const shown = (id: string) => connectors.find((connector) => connector.id === id);

  return {
    setup,
    status: store ? (current?.status ?? 'loading') : 'unavailable',
    unreadableCode: current?.unreadableCode ?? null,
    connectors,
    secretLiteralKeys: current?.secretLiteralKeys ?? NO_KEYS,
    vaultRoot,
    allowedHere,
    isOnHere,
    waitingHere,
    changedSinceAllowed,
    allowHere: (id) => {
      const connector = shown(id);
      return connector
        ? recordApproval('connector', vaultRoot, id, connectorFingerprint(connector))
        : false;
    },
    reload,
    setEnabled: (id, enabled) => {
      const connector = shown(id);
      // Before the write, so the row never reads "waiting" between the two.
      if (enabled && connector) {
        recordApproval('connector', vaultRoot, id, connectorFingerprint(connector));
      }
      return run((s) => s.setEnabled(id, enabled));
    },
    upsert: (connector, options) => {
      const before = shown(connector.id);
      if (options?.allowHere || (before !== undefined && allowedHere(before))) {
        recordApproval('connector', vaultRoot, connector.id, connectorFingerprint(connector));
      }
      return run((s) => s.upsert(connector));
    },
    remove: async (id) => {
      const result = await run((s) => s.remove(id));
      if (result?.status === 'saved') forgetApproval('connector', vaultRoot, id);
      return result;
    },
  };
}
