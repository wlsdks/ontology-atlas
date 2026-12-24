/**
 * The servers a person attached, as Rust tells the file (`src-tauri/crates/vault-records/src/connectors.rs`)
 * and changes it (`src-tauri/src/vault/connectors_change.rs`). The page names one change and the
 * version it saw, and never holds the file's text. A file that is not told as ready blocks every
 * change: overwriting one a newer Atlas wrote would delete someone's connectors.
 */
import type {
  Connector,
  ConnectorAsked,
  ConnectorChange,
  ConnectorsChangeAsked,
  ConnectorsFile,
  ConnectorVariable,
} from '@/shared/contract/vault';
import { parseNativeError } from '@/shared/lib/desktop-shell/native-error';
import { failureCodeOf } from '@/shared/lib/failures/failure-code';

import type { ConnectorRecord, ConnectorValueEntry } from './connector-record';
import { retryOnceIfChanged } from '../vault-folder/checked-save';
import { ChangedOnDiskError } from '../vault-folder/native-vault/changed-on-disk';
import { changeTauriConnectors } from '../vault-folder/native-vault/tauri-connectors-change';
import { toldRecord, type Untold } from '../vault-folder/told-record';

export { CONNECTORS_RELATIVE_PATH } from '../vault-folder/native-vault/tauri-connectors-change';

type ToldConnectors = ConnectorsFile | Untold;
type UntoldCode = Untold['code'];

/** The file in the open folder. `change` throws `ChangedOnDiskError` when the file is not the version seen. */
export interface ConnectorsMedium {
  told(): Promise<ToldConnectors>;
  change(asked: ConnectorsChangeAsked): Promise<ConnectorsFile>;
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

export type ConnectorWriteResult = { connectors: ConnectorRecord[] } & (
  | { status: 'saved'; secretLiteralKeys: string[] }
  /** `blocked_secret`: a value under a credential's name would have been written in plain text. */
  | { status: 'blocked_secret' | 'blocked_malformed' | 'blocked_newer' | 'conflict' | 'cancelled' }
  | { status: 'blocked_unavailable'; code: UntoldCode }
  /** `code` has the sentence that says why, when there is one. */
  | { status: 'write_failed'; code: string | null }
);

export interface ConnectorStore {
  read(): Promise<ConnectorReadResult>;
  setEnabled(id: string, enabled: boolean): Promise<ConnectorWriteResult>;
  upsert(connector: ConnectorRecord): Promise<ConnectorWriteResult>;
  remove(id: string): Promise<ConnectorWriteResult>;
  /** Library setup only: changed while its row is the `expected` one, or none, and no sibling has its name. */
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

/** What the page sends of a record. A mark that the file holds a token stays here, so saving the server drops the token. */
function askedOf({ id, name, transport, command, args, url, env, headers, enabled, origin }: ConnectorRecord): ConnectorAsked {
  const entry = ({ name, secretRef, value, secretLiteral }: ConnectorValueEntry) => ({
    name,
    secretRef: secretRef ?? null,
    value: (secretLiteral ? null : value) ?? null,
  });
  return {
    id, name, transport, args, enabled,
    command: command ?? null, url: url ?? null, origin: origin ?? null,
    env: env.map(entry), headers: headers.map(entry),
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

/** Why a file that was read so is not changed, or `null` when it may be. */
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

const REFUSALS = {
  'connectors-damaged': 'blocked_malformed',
  'connectors-plain-secret': 'blocked_secret',
  'connectors-setup-conflict': 'conflict',
  'written-by-newer-atlas': 'blocked_newer',
} as const;

/** What Rust refused, over a list that is still true. */
function refusedWith(error: unknown, connectors: ConnectorRecord[]): ConnectorWriteResult {
  const code = parseNativeError(error).code ?? failureCodeOf(error);
  const status = code !== null && Object.hasOwn(REFUSALS, code) ? REFUSALS[code as keyof typeof REFUSALS] : null;
  return status ? { status, connectors } : { status: 'write_failed', code, connectors };
}

export function createConnectorStore({ told, change }: ConnectorsMedium): ConnectorStore {
  let queue: Promise<unknown> = Promise.resolve();
  const enqueue = <T,>(job: () => Promise<T>): Promise<T> => {
    // The next job runs after this one settles either way; its caller holds its failure.
    const run = queue.then(job, job);
    queue = run;
    return run;
  };

  const readCurrent = async (): Promise<ConnectorReadResult> => readResultOf(await told());

  /** Made on the version just told; when another program wrote in between, once more on what it wrote. */
  const enqueueChange = (
    asked: Omit<ConnectorsChangeAsked, 'seen'>,
    isCurrent: () => boolean = () => true,
  ): Promise<ConnectorWriteResult> => {
    const attempt = async (): Promise<ConnectorWriteResult> => {
      if (!isCurrent()) return { status: 'cancelled', connectors: [] };
      const file = await told();
      const read = readResultOf(file);
      if (!isCurrent()) return { status: 'cancelled', connectors: read.connectors };
      const block = blocked(read);
      if (block) return block;
      try {
        const { connectors, secretLiteralKeys } = readResultOf(
          await change({ ...asked, seen: file.kind === 'ready' ? file.version : null }),
        );
        return { status: 'saved', connectors, secretLiteralKeys };
      } catch (error) {
        if (error instanceof ChangedOnDiskError) throw error;
        return refusedWith(error, read.connectors);
      }
    };
    return enqueue(async () => {
      try {
        return await retryOnceIfChanged(attempt);
      } catch (error) {
        if (!(error instanceof ChangedOnDiskError)) throw error;
        return { status: 'write_failed', code: null, connectors: (await readCurrent()).connectors };
      }
    });
  };

  const save = (record: ConnectorRecord): ConnectorChange => ({ kind: 'save', ...askedOf(record) });

  return {
    read: () => enqueue(readCurrent),
    guardSetup: (record, expected, activate, isCurrent) =>
      enqueueChange(
        {
          change: expected
            ? { kind: 'switch', id: record.id, isOn: activate || expected.enabled }
            : save({ ...record, enabled: false }),
          expected: { server: expected && askedOf(expected) },
        },
        isCurrent,
      ),
    setEnabled: (id, isOn) => enqueueChange({ change: { kind: 'switch', id, isOn } }),
    upsert: (connector) => enqueueChange({ change: save(connector) }),
    remove: (id) => enqueueChange({ change: { kind: 'remove', id } }),
  };
}

/** The store of the open folder's own file. */
export function createVaultFileConnectorStore(handle: FileSystemDirectoryHandle): ConnectorStore {
  return createConnectorStore({
    told: () => toldRecord('vault_connectors', handle),
    change: (asked) => changeTauriConnectors(handle, asked),
  });
}
