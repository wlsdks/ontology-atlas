/**
 * The servers a person attached, as Rust tells the file (`src-tauri/crates/vault-records/src/connectors.rs`)
 * and changes it (`src-tauri/crates/granted-vault/src/connectors_change.rs`). The page names one change and the
 * version it saw, and never holds the file's text. A file that is not told as ready blocks every
 * change: overwriting one a newer Atlas wrote would delete someone's connectors.
 */
import type {
  ConnectorAsked,
  ConnectorChange,
  ConnectorsChangeAsked,
  ConnectorRow,
  ConnectorsFile,
  ConnectorVariable,
  UnreadRows,
} from '@/shared/contract/vault';
import { parseNativeError } from '@/shared/lib/desktop-shell/native-error';
import { failureCodeOf } from '@/shared/lib/failures/failure-code';

import { settleConsent } from './connector-consent';
import type { ConnectorRecord, ConnectorValueEntry } from './connector-record';
import { retryOnceIfChanged } from '../vault-folder/checked-save';
import { ChangedOnDiskError } from '../vault-folder/native-vault/changed-on-disk';
import { changeTauriConnectors } from '../vault-folder/native-vault/tauri-connectors-change';
import { getTauriVaultRootPath } from '../vault-folder/native-vault/tauri-vault-runtime';
import { toldRecord, type Untold } from '../vault-folder/told-record';

export { CONNECTORS_RELATIVE_PATH } from '../vault-folder/native-vault/tauri-connectors-change';

type ToldConnectors = ConnectorsFile | Untold;
type UntoldCode = Untold['code'];

/** The file in the open folder. `change` throws `ChangedOnDiskError` when the file is not the version seen. */
export interface ConnectorsMedium {
  /** The folder this computer's permissions are kept for; null where nothing is ever allowed. */
  folder(): string | null;
  told(): Promise<ToldConnectors>;
  change(asked: ConnectorsChangeAsked): Promise<ConnectorsFile>;
}

export type ConnectorReadResult =
  | {
      status: 'ok';
      connectors: ConnectorRecord[];
      secretLiteralKeys: string[];
      /** Rows of the file that no Atlas session can use, which `connectors` leaves out. */
      unread: UnreadRows;
    }
  | { status: 'missing' | 'malformed' | 'newer'; connectors: []; secretLiteralKeys: [] }
  /** Not known what the file holds; `code` has the sentence that says why. */
  | { status: 'unavailable'; code: UntoldCode; connectors: []; secretLiteralKeys: [] };

export type ConnectorWriteResult = { connectors: ConnectorRecord[] } & (
  | { status: 'saved'; secretLiteralKeys: string[]; unread: UnreadRows }
  | { status: 'cancelled' }
  | { status: 'blocked_unavailable'; code: UntoldCode }
  /**
   * `code` has the sentence that says why, when there is one. `blocked_secret`: a secret would have
   * been written in plain text. `changed`: the server is not the one the screen showed.
   */
  | {
      status: 'blocked_malformed' | 'blocked_newer' | 'blocked_secret' | 'changed' | 'conflict' | 'write_failed';
      code: string | null;
    }
);

/** What a save makes of the server as it stands when its turn comes; null when that is not what it was pressed on. */
export type ConnectorEdit = (now: ConnectorRecord) => ConnectorRecord | null;

export interface ConnectorStore {
  read(): Promise<ConnectorReadResult>;
  /** Whether the file still holds the row the record was read from. */
  isShown(connector: ConnectorRecord): Promise<boolean>;
  /** Every keychain place the file names now, also in a row that does not read; null when it is not known. */
  placesNamed(): Promise<ReadonlySet<string> | null>;
  setEnabled(id: string, enabled: boolean): Promise<ConnectorWriteResult>;
  /** A new server, or a row of the file that is still exactly the one the record was read from. */
  upsert(connector: ConnectorRecord): Promise<ConnectorWriteResult>;
  /** These change the row the record was read from, with this store's own changes since, or nothing when it is another by now. */
  edit(connector: ConnectorRecord, to: ConnectorEdit): Promise<ConnectorWriteResult>;
  rename(connector: ConnectorRecord, name: string): Promise<ConnectorWriteResult>;
  remove(connector: ConnectorRecord): Promise<ConnectorWriteResult>;
  /** Library setup only: changed while its row is the `expected` one, or none, and no sibling has its name. */
  guardSetup(record: ConnectorRecord, expected: ConnectorRecord | null, activate: boolean,
    isCurrent: () => boolean): Promise<ConnectorWriteResult>;
}

export const NONE_UNREAD: UnreadRows = { count: 0, hasSecret: false };

const emptyRead = (): { connectors: []; secretLiteralKeys: [] } => ({ connectors: [], secretLiteralKeys: [] });

function entryOf({ name, secretRef, value, hasPlainSecret, isExposed, isSecretName }: ConnectorVariable): ConnectorValueEntry {
  return {
    name,
    ...(secretRef === null ? {} : { secretRef }),
    ...(value === null ? {} : { value }),
    ...(hasPlainSecret ? { secretLiteral: true } : {}),
    ...(isExposed ? { exposed: true } : {}),
    ...(isSecretName ? { secretName: true } : {}),
  };
}

function recordOf({ server, version, line, isLineSecret }: ConnectorRow, folder: string | null): ConnectorRecord {
  const { command, url, origin, env, headers, ...told } = server;
  return {
    ...told,
    rowVersion: version,
    line,
    ...(folder === null ? {} : { folder }),
    ...(isLineSecret ? { lineHoldsSecret: true } : {}),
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

function readResultOf(told: ToldConnectors, folder: string | null): ConnectorReadResult {
  switch (told.kind) {
    case 'ready':
      return {
        status: 'ok',
        connectors: told.rows.map((row) => recordOf(row, folder)),
        secretLiteralKeys: told.rows.flatMap(({ server: { name, env, headers } }) =>
          [...env, ...headers].filter((entry) => entry.hasPlainSecret).map((entry) => `${name}.${entry.name}`)),
        unread: told.unread,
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
      return { status: 'blocked_malformed', code: 'connectors-damaged', connectors: [] };
    case 'newer':
      return { status: 'blocked_newer', code: 'written-by-newer-atlas', connectors: [] };
    case 'unavailable':
      return { status: 'blocked_unavailable', code: read.code, connectors: [] };
    default:
      return null;
  }
}

const REFUSALS = {
  'connectors-damaged': 'blocked_malformed',
  'connectors-plain-secret': 'blocked_secret',
  'connectors-server-changed': 'changed',
  'connectors-setup-conflict': 'conflict',
  'written-by-newer-atlas': 'blocked_newer',
} as const;

/** What Rust refused, over a list that is still true. */
function refusedWith(error: unknown, connectors: ConnectorRecord[]): ConnectorWriteResult {
  const code = parseNativeError(error).code ?? failureCodeOf(error);
  const status = code !== null && Object.hasOwn(REFUSALS, code) ? REFUSALS[code as keyof typeof REFUSALS] : null;
  return { status: status ?? 'write_failed', code, connectors };
}

export function createConnectorStore({ folder, told, change }: ConnectorsMedium): ConnectorStore {
  let queue: Promise<unknown> = Promise.resolve();
  const enqueue = <T,>(job: () => Promise<T>): Promise<T> => {
    // The next job runs after this one settles either way; its caller holds its failure.
    const run = queue.then(job, job);
    queue = run;
    return run;
  };

  /** The version each row has since this store's own changes, so the next of two quick ones finds it. */
  const ours = new Map<string, string>();
  const rowsOf = (file: ToldConnectors, id: string): ConnectorRow[] =>
    file.kind === 'ready' ? file.rows.filter(({ server }) => server.id === id) : [];
  const versionsOf = (file: ToldConnectors, id: string): string[] => rowsOf(file, id).map(({ version }) => version);
  const rowShown = (file: ToldConnectors, { id, rowVersion }: ConnectorRecord): string | null =>
    rowVersion === undefined ? null
    : versionsOf(file, id).includes(rowVersion) ? rowVersion
    : ours.get(rowVersion) ?? rowVersion;
  const noteOurs = (before: ToldConnectors, after: ToldConnectors, { id }: { id: string }) => {
    const [had, has] = [rowsOf(before, id), rowsOf(after, id)];
    const replaced = had.find(({ version }) => !has.some((row) => row.version === version));
    const now = has.find(({ version }) => !had.some((row) => row.version === version));
    if (!replaced) return;
    settleConsent(folder(), recordOf(replaced, folder()), now ? recordOf(now, folder()) : null);
    if (!now) return;
    for (const [older, newest] of ours) if (newest === replaced.version) ours.set(older, now.version);
    ours.set(replaced.version, now.version);
    ours.delete(now.version);
  };

  const readCurrent = async (): Promise<ConnectorReadResult> => readResultOf(await told(), folder());

  /**
   * Asked on the file just told, null when the row is not the one meant; when another program wrote in
   * between, once more on what it wrote.
   */
  const enqueueChange = (
    ask: (file: ToldConnectors, rows: readonly ConnectorRecord[]) => Omit<ConnectorsChangeAsked, 'seen'> | null,
    isCurrent: () => boolean = () => true,
  ): Promise<ConnectorWriteResult> => {
    const attempt = async (): Promise<ConnectorWriteResult> => {
      if (!isCurrent()) return { status: 'cancelled', connectors: [] };
      const file = await told();
      const read = readResultOf(file, folder());
      if (!isCurrent()) return { status: 'cancelled', connectors: read.connectors };
      const block = blocked(read);
      if (block) return block;
      const asked = ask(file, read.connectors);
      if (!asked) return { status: 'changed', code: 'connectors-server-changed', connectors: read.connectors };
      try {
        const after = await change({ ...asked, seen: file.kind === 'ready' ? file.version : null });
        noteOurs(file, after, asked.change);
        const now = readResultOf(after, folder());
        const unread = now.status === 'ok' ? now.unread : NONE_UNREAD;
        return { status: 'saved', connectors: now.connectors, secretLiteralKeys: now.secretLiteralKeys, unread };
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
    isShown: (connector) => enqueue(async () => {
      const file = await told();
      const shown = rowShown(file, connector);
      return shown !== null && versionsOf(file, connector.id).includes(shown);
    }),
    placesNamed: () => enqueue(async () => {
      const file = await told();
      if (file.kind === 'absent') return new Set<string>();
      return file.kind === 'ready' ? new Set(file.places) : null;
    }),
    guardSetup: (record, expected, activate, isCurrent) =>
      enqueueChange(
        () => ({
          change: expected
            ? { kind: 'switch', id: record.id, isOn: activate || expected.enabled }
            : save({ ...record, enabled: false }),
          expected: { server: expected && askedOf(expected) },
          shown: null,
        }),
        isCurrent,
      ),
    setEnabled: (id, isOn) => enqueueChange(() => ({ change: { kind: 'switch', id, isOn }, shown: null })),
    upsert: (connector) => enqueueChange(() => ({ change: save(connector), shown: connector.rowVersion ?? null })),
    edit: (connector, to) => enqueueChange((file, rows) => {
      const shown = rowShown(file, connector);
      const now = rows.find(({ id, rowVersion }) => id === connector.id && rowVersion === shown);
      const next = now ? to(now) : null;
      return next && { change: save(next), shown };
    }),
    rename: (connector, name) => enqueueChange((file) => ({ change: { kind: 'rename', id: connector.id, name }, shown: rowShown(file, connector) })),
    remove: (connector) => enqueueChange((file) => ({ change: { kind: 'remove', id: connector.id }, shown: rowShown(file, connector) })),
  };
}

/** The store of the open folder's own file. */
export function createVaultFileConnectorStore(handle: FileSystemDirectoryHandle): ConnectorStore {
  return createConnectorStore({
    folder: () => getTauriVaultRootPath(handle) ?? null,
    told: () => toldRecord('vault_connectors', handle),
    change: (asked) => changeTauriConnectors(handle, asked),
  });
}
