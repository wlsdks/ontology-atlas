import { useCallback, useEffect, useMemo, useLayoutEffect, useState } from 'react';

import type { UnreadRows } from '@/shared/contract/vault';
import { connectorFingerprint, type ConnectorRecord } from '@/shared/lib/connectors/connector-record';
import {
  type ConnectorReadResult,
  type ConnectorStore,
  type ConnectorWriteResult,
  NONE_UNREAD,
  createVaultFileConnectorStore,
} from '@/shared/lib/connectors/connector-store';
import {
  forgetApproval,
  forgetLineTexts,
  listMachineApprovals,
  readMachineApprovals,
  recordApproval,
  useMachineApprovals,
  type MachineApprovals,
} from '@/shared/lib/connectors/machine-approvals';
import { createConnectorSetup, type ConnectorSetup } from '@/shared/lib/connectors/connector-setup';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

import { withLine } from './connector-line';
import type { TokenUses } from './connector-secrets';

/** The file is the source of truth: each change is made by Rust on the version it re-read (`connector-store.ts`) and its answer updates the screen, since an optimistic copy could disagree with a folder edited elsewhere. Keychain tokens and agent spawning stay app-only. */
export interface VaultConnectorsState extends TokenUses {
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
  /** The rows of the file that no session can use, which `connectors` leaves out. */
  unread: UnreadRows;
  /** Null on the web, where nothing attaches, so nothing is asked. */
  vaultRoot: string | null;
  allowedHere: (connector: ConnectorRecord) => boolean;
  isOnHere: (connector: ConnectorRecord) => boolean;
  waitingHere: ReadonlySet<ConnectorRecord>;
  changedSinceAllowed: ReadonlySet<ConnectorRecord>;
  /** Both take the row that was pressed: an id may stand on two of them. */
  allowHere: (connector: ConnectorRecord) => boolean;
  reload: () => Promise<void>;
  isShown: (connector: ConnectorRecord) => Promise<boolean>;
  setEnabled: (connector: ConnectorRecord, enabled: boolean) => Promise<ConnectorWriteResult | null>;
  upsert: (connector: ConnectorRecord) => Promise<ConnectorWriteResult | null>;
  rename: (connector: ConnectorRecord, name: string) => Promise<ConnectorWriteResult | null>;
  /** Another command or address: this computer's permission was for the old one, so it is asked for again. */
  changeLine: (connector: ConnectorRecord, line: string) => Promise<ConnectorWriteResult | null>;
  remove: (connector: ConnectorRecord) => Promise<ConnectorWriteResult | null>;
}

/** Stable, so a consumer memoising on `connectors` does not rebuild its session descriptor. */
const NONE: ConnectorRecord[] = [];
const NO_KEYS: string[] = [];
const NO_ROWS: ReadonlySet<ConnectorRecord> = new Set();

interface Loaded {
  store: ConnectorStore;
  status: 'ready' | 'malformed' | 'newer' | 'unreadable';
  unreadableCode: string | null;
  connectors: ConnectorRecord[];
  secretLiteralKeys: string[];
  unread: UnreadRows;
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
    unread: result.status === 'ok' ? result.unread : NONE_UNREAD,
  };
}

/** By the digest Rust tells; by the text of the line only until `forgetLineTexts` has been over the entry. */
function approvesLine(approvals: MachineApprovals, vaultRoot: string | null, connector: ConnectorRecord): boolean {
  if (connector.line === undefined) return false;
  return [connector.line, connectorFingerprint(connector)]
    .some((line) => approvals.approves('connector', vaultRoot, connector.id, line));
}

function allowLine(vaultRoot: string | null, { id, line }: ConnectorRecord): boolean {
  return line !== undefined && recordApproval('connector', vaultRoot, id, line);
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
    approved: (record) => approvesLine(readMachineApprovals(), vaultRoot, record),
    approve: (record) => allowLine(vaultRoot, record),
  }) : null, [store, vaultRoot, session, handle]);

  useEffect(() => { void forgetLineTexts(); }, []);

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
    async (
      job: (store: ConnectorStore) => Promise<ConnectorWriteResult>,
      onSaved?: (connectors: readonly ConnectorRecord[]) => void,
    ) => {
      if (!store) return null;
      const result = await job(store);
      if (result.status === 'saved') onSaved?.(result.connectors);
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
        unread:
          result.status === 'saved' ? result.unread
          : previous?.store === store ? previous.unread
          : NONE_UNREAD,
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
    (connector: ConnectorRecord) => approvesLine(approvals, vaultRoot, connector),
    [approvals, vaultRoot],
  );
  const isOnHere = useCallback(
    (connector: ConnectorRecord) =>
      vaultRoot === null ? connector.enabled : connector.enabled && allowedHere(connector),
    [allowedHere, vaultRoot],
  );
  const waitingHere = useMemo(() => {
    if (vaultRoot === null) return NO_ROWS;
    const rows = connectors.filter((connector) => connector.enabled && !allowedHere(connector));
    return rows.length > 0 ? new Set(rows) : NO_ROWS;
  }, [allowedHere, connectors, vaultRoot]);
  const changedSinceAllowed = useMemo(() => {
    const rows = [...waitingHere].filter(({ id }) => approvals.allowed('connector', vaultRoot, id) !== null);
    return rows.length > 0 ? new Set(rows) : NO_ROWS;
  }, [approvals, vaultRoot, waitingHere]);

  // A press consents to the record as the screen shows it.
  const allowHere = (connector: ConnectorRecord) => allowLine(vaultRoot, connector);

  /** Rust saves over the very row that was read, so what an allowed one is now is this person's own. */
  const saveOver = (connector: ConnectorRecord, job: (store: ConnectorStore) => Promise<ConnectorWriteResult>) => {
    const before = connectors.find(({ rowVersion }) => rowVersion !== undefined && rowVersion === connector.rowVersion);
    const isAllowed = before !== undefined && allowedHere(before);
    return run(job, (after) => {
      const its = after.filter(({ id }) => id === connector.id);
      if (isAllowed && its.length === 1) allowHere(its[0]!);
    });
  };

  return {
    setup,
    status: store ? (current?.status ?? 'loading') : 'unavailable',
    unreadableCode: current?.unreadableCode ?? null,
    connectors,
    secretLiteralKeys: current?.secretLiteralKeys ?? NO_KEYS,
    unread: current?.unread ?? NONE_UNREAD,
    vaultRoot,
    allowedHere,
    isOnHere,
    waitingHere,
    changedSinceAllowed,
    allowHere,
    reload,
    isShown: async (connector) => (await store?.isShown(connector)) ?? false,
    placesNamed: async () => (await store?.placesNamed()) ?? null,
    isAllowedElsewhere: (connectorId) => listMachineApprovals()
      .some(({ subject, folder, id }) => subject === 'connector' && folder !== vaultRoot && id === connectorId),
    setEnabled: (connector, enabled) => {
      // Before the write, so the row never reads "waiting" between the two.
      if (enabled) allowHere(connector);
      return run((s) => s.setEnabled(connector.id, enabled));
    },
    upsert: (connector) => saveOver(connector, (s) => s.upsert(connector)),
    rename: (connector, name) => saveOver(connector, (s) => s.rename(connector, name)),
    changeLine: (connector, line) => run((s) => s.upsert(withLine(connector, line))),
    remove: (connector) => run((s) => s.remove(connector), (after) => {
      if (!after.some(({ id }) => id === connector.id)) forgetApproval('connector', vaultRoot, connector.id);
    }),
  };
}
