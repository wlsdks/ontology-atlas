/**
 * `.ontology-atlas/connectors.json`: the external MCP servers attached to in-app agent sessions.
 * It is plain text in the person's folder, so it never holds a secret: a credential-shaped variable
 * carries only a keychain `secretRef`, and the serializer throws on a literal. A hand-written
 * literal is flagged on read, never carried into memory, and dropped by the next save.
 */

import { readConnectorAddress } from './connector-address';
import { HIDDEN_IN_CONNECTOR_TEXT } from './connector-hidden-character';

export const CONNECTOR_STORE_VERSION = 1;

/**
 * The transports an ACP `session/new` carries (claude-agent-acp 0.74.0, codex-acp 1.6.2); neither
 * adapter accepts the deprecated SSE.
 */
export const CONNECTOR_TRANSPORTS = ['stdio', 'http'] as const;
export type ConnectorTransport = (typeof CONNECTOR_TRANSPORTS)[number];

/**
 * `secretRef` is the person's per-variable choice of keychain over file; its presence is that
 * choice. The name still sets a floor: a credential-shaped name may never carry a literal in the
 * file (`serializeConnectorState` refuses it).
 */
export interface ConnectorValueEntry {
  name: string;
  /** A literal. Refused at write time for a credential-shaped name. */
  value?: string;
  /** The keychain account holding the value. Present exactly when the keychain holds this one. */
  secretRef?: string;
  /**
   * Set on read when the file held a plaintext value for a credential-shaped name. The value is
   * **not** carried; this flag exists so the screen can say what happened.
   */
  secretLiteral?: boolean;
}

export interface ConnectorRecord {
  /** Stable across renames, so a keychain reference survives the person retitling the server. */
  id: string;
  /**
   * The name the agent will see. **Collisions are silent**: codex-acp drops an ACP-supplied server
   * whose name any config layer already holds, so the screen warns before this is saved.
   */
  name: string;
  transport: ConnectorTransport;
  /** stdio only. */
  command?: string;
  args: string[];
  /** http only. */
  url?: string;
  env: ConnectorValueEntry[];
  headers: ConnectorValueEntry[];
  /** Off until the person turns it on. Nothing is attached to a session by being written here. */
  enabled: boolean;
  /** Where it came from: a `DiscoverySource` id, `catalogue:…`, or `INSTALL_LINK_ORIGIN`. Informational only. */
  origin?: string;
}

/** The `origin` of a connector whose form a link from outside Atlas filled in. */
export const INSTALL_LINK_ORIGIN = 'install-link';

export interface ConnectorState {
  connectors: ConnectorRecord[];
}

/**
 * Deliberately broad: over-refusing costs one keychain step, under-refusing puts a live token in a
 * file that syncs and gets pasted into issues.
 */
const SECRET_KEY_PATTERN = /(token|secret|password|passwd|credential|api[-_]?key|authorization|bearer|\bkey\b|_key|key_|key$)/i;

export function looksLikeSecretKey(name: string): boolean {
  return SECRET_KEY_PATTERN.test(name.trim());
}

/** Keyed by the record's id, not its name, so a rename does not orphan the token. */
export function connectorSecretRef(connectorId: string, variableName: string): string {
  return `connector:${connectorId}:${variableName}`;
}

/**
 * A reference naming another connector's entry would have Rust put that token in this line. Rust
 * sees the server's name, not the record's id, so ownership can only be checked here.
 */
export function ownsSecretRef(connectorId: string, entry: ConnectorValueEntry): boolean {
  return entry.secretRef === connectorSecretRef(connectorId, entry.name);
}

/** Problem codes a record can carry. The sentence for each lives in `messages/<locale>.json`. */
export type ConnectorProblem =
  | 'name-empty'
  | 'name-not-unique'
  | 'command-missing'
  | 'command-not-absolute'
  | 'url-missing'
  | 'url-not-http'
  | 'url-unreadable'
  | 'url-user-info'
  | 'secret-literal'
  | 'secret-ref-foreign'
  | 'value-missing';

/**
 * `command-not-absolute`: the agent's spawned connectors inherit an environment without `PATH`
 * (`SHARED_RUNTIME_ENV` in `src-tauri/src/acp/launch/runtime_environment.rs`), so a bare `npx` silently
 * attaches no tools.
 */
export function connectorProblems(
  record: ConnectorRecord,
  siblings: readonly ConnectorRecord[] = [],
  /**
   * Omitted means "not asked", not "none": a surface that cannot see the keychain must not call a
   * healthy connector broken. Pass it only where it was really read.
   */
  storedRefs?: ReadonlySet<string>,
): ConnectorProblem[] {
  const problems: ConnectorProblem[] = [];
  const name = record.name.trim();
  if (!name) problems.push('name-empty');
  else if (
    siblings.some((other) => other.id !== record.id && other.name.trim() === name)
  ) {
    problems.push('name-not-unique');
  }
  if (record.transport === 'stdio') {
    const command = record.command?.trim() ?? '';
    if (!command) problems.push('command-missing');
    else if (!command.startsWith('/') && !/^[A-Za-z]:[\\/]/.test(command)) {
      problems.push('command-not-absolute');
    }
  } else {
    const url = record.url?.trim() ?? '';
    if (!url) problems.push('url-missing');
    else if (!/^https?:\/\//i.test(url)) problems.push('url-not-http');
    else {
      // A client refuses to open an address with a user name in it, and the name hides the real host.
      const address = readConnectorAddress(url);
      if (!address) problems.push('url-unreadable');
      else if (address.hasUserInfo) problems.push('url-user-info');
    }
  }
  if ([...record.env, ...record.headers].some(entryHoldsSecretLiteral)) {
    problems.push('secret-literal');
  }
  if (
    [...record.env, ...record.headers].some(
      (entry) => typeof entry.secretRef === 'string' && !ownsSecretRef(record.id, entry),
    )
  ) {
    problems.push('secret-ref-foreign');
  }
  /* An empty keychain entry would attach the connector without its credential, every call refused. */
  if (
    storedRefs
    && [...record.env, ...record.headers].some(
      (entry) => ownsSecretRef(record.id, entry) && !storedRefs.has(entry.secretRef!),
    )
  ) {
    problems.push('value-missing');
  }
  return problems;
}

/**
 * Whether what runs holds a character the screen does not show. The name is left out: it starts
 * nothing, and a joined emoji in it is a person's own.
 */
export function runsHiddenCharacter(record: ConnectorRecord): boolean {
  const names = [...record.env, ...record.headers].map((entry) => entry.name);
  return [record.command ?? '', ...record.args, record.url ?? '', ...names].some((text) => HIDDEN_IN_CONNECTOR_TEXT.test(text));
}

/**
 * What this Mac's allowance covers: everything but the switch and `origin`. Non-secret values
 * count, because `NODE_OPTIONS` or a base address changes what runs and where a token goes.
 */
export function connectorFingerprint(connector: ConnectorRecord): string {
  const entries = (list: readonly ConnectorValueEntry[]) =>
    list.map((entry) => [
      entry.name,
      entry.secretRef ?? null,
      entry.secretLiteral ? null : (entry.value ?? null),
    ]);
  return JSON.stringify({
    v: 1,
    name: connector.name.trim(),
    transport: connector.transport,
    command: connector.command?.trim() ?? null,
    args: connector.args,
    url: connector.url?.trim() ?? null,
    env: entries(connector.env),
    headers: entries(connector.headers),
  });
}

function entryHoldsSecretLiteral(entry: ConnectorValueEntry): boolean {
  if (entry.secretLiteral) return true;
  return typeof entry.value === 'string' && looksLikeSecretKey(entry.name);
}

export class ConnectorSecretLiteralError extends Error {
  readonly keys: string[];
  constructor(keys: string[]) {
    super(`connector-secret-literal:${keys.join(',')}`);
    this.keys = keys;
    this.name = 'ConnectorSecretLiteralError';
  }
}

/** Throws on a credential-shaped literal: the only path from records to bytes is the last stop. */
export function serializeConnectorState(state: ConnectorState): string {
  const offenders = state.connectors.flatMap((connector) =>
    [...connector.env, ...connector.headers]
      .filter((entry) => typeof entry.value === 'string' && looksLikeSecretKey(entry.name))
      .map((entry) => `${connector.name}.${entry.name}`),
  );
  if (offenders.length > 0) throw new ConnectorSecretLiteralError(offenders);
  return `${JSON.stringify(
    {
      version: CONNECTOR_STORE_VERSION,
      connectors: state.connectors.map((connector) => ({
        id: connector.id,
        name: connector.name,
        transport: connector.transport,
        ...(connector.command === undefined ? {} : { command: connector.command }),
        args: connector.args,
        ...(connector.url === undefined ? {} : { url: connector.url }),
        env: connector.env.map(serializeEntry),
        headers: connector.headers.map(serializeEntry),
        enabled: connector.enabled,
        ...(connector.origin === undefined ? {} : { origin: connector.origin }),
      })),
    },
    null,
    2,
  )}\n`;
}

/** A `secretLiteral` entry is written **without** the literal — a save cleans the file. */
function serializeEntry(entry: ConnectorValueEntry) {
  return {
    name: entry.name,
    ...(entry.secretRef === undefined ? {} : { secretRef: entry.secretRef }),
    ...(entry.value === undefined || entry.secretLiteral ? {} : { value: entry.value }),
  };
}

export interface ConnectorParseResult {
  connectors: ConnectorRecord[];
  /** True when the text is not this file at all — the caller must not overwrite it blindly. */
  malformed: boolean;
  /** `<connector>.<variable>` for every plaintext credential found. The value is not carried. */
  secretLiteralKeys: string[];
}

export function deserializeConnectorState(text: string): ConnectorParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { connectors: [], malformed: true, secretLiteralKeys: [] };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { connectors: [], malformed: true, secretLiteralKeys: [] };
  }
  const root = parsed as Record<string, unknown>;
  if (root.version !== CONNECTOR_STORE_VERSION || !Array.isArray(root.connectors)) {
    return { connectors: [], malformed: true, secretLiteralKeys: [] };
  }
  const secretLiteralKeys: string[] = [];
  const connectors: ConnectorRecord[] = [];
  for (const raw of root.connectors) {
    const record = readRecord(raw, secretLiteralKeys);
    if (record) connectors.push(record);
  }
  return { connectors, malformed: false, secretLiteralKeys };
}

function readRecord(raw: unknown, secretLiteralKeys: string[]): ConnectorRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const node = raw as Record<string, unknown>;
  const id = typeof node.id === 'string' ? node.id : '';
  const name = typeof node.name === 'string' ? node.name : '';
  const transport = node.transport;
  if (!id || !name) return null;
  if (transport !== 'stdio' && transport !== 'http') return null;
  const env = readEntries(node.env, name, secretLiteralKeys);
  const headers = readEntries(node.headers, name, secretLiteralKeys);
  return {
    id,
    name,
    transport,
    ...(typeof node.command === 'string' ? { command: node.command } : {}),
    args: Array.isArray(node.args) ? node.args.filter((a): a is string => typeof a === 'string') : [],
    ...(typeof node.url === 'string' ? { url: node.url } : {}),
    env,
    headers,
    // Absent means off. A connector that turns itself on because a field went missing is the
    // one behaviour a default-off promise cannot survive.
    enabled: node.enabled === true,
    ...(typeof node.origin === 'string' ? { origin: node.origin } : {}),
  };
}

function readEntries(
  raw: unknown,
  connectorName: string,
  secretLiteralKeys: string[],
): ConnectorValueEntry[] {
  if (!Array.isArray(raw)) return [];
  const entries: ConnectorValueEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const node = item as Record<string, unknown>;
    const name = typeof node.name === 'string' ? node.name.trim() : '';
    if (!name) continue;
    const secretRef = typeof node.secretRef === 'string' ? node.secretRef : undefined;
    const value = typeof node.value === 'string' ? node.value : undefined;
    if (value !== undefined && looksLikeSecretKey(name)) {
      // The value stops here. It is not carried into memory, not returned, not logged — the
      // screen is told which variable it was, and that is all it needs to offer the keychain.
      secretLiteralKeys.push(`${connectorName}.${name}`);
      entries.push({ name, secretLiteral: true, ...(secretRef ? { secretRef } : {}) });
      continue;
    }
    entries.push({
      name,
      ...(secretRef === undefined ? {} : { secretRef }),
      ...(value === undefined ? {} : { value }),
    });
  }
  return entries;
}
