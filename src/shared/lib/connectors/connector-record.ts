/**
 * `.ontology-atlas/connectors.json`: the external MCP servers attached to in-app agent sessions.
 * It is plain text in the person's folder, so it should hold no secret: a credential's variable
 * carries only a keychain `secretRef`. Rust reads and changes the file
 * (`src-tauri/crates/vault-records/src/connectors.rs`) and says what is a secret; it refuses to write
 * a new literal and marks one written by hand.
 */

import { HAND_SERVER_NAME } from '@/shared/config';

import { readConnectorAddress } from './connector-address';
import { HIDDEN_IN_CONNECTOR_TEXT } from './connector-hidden-character';

/**
 * The transports an ACP `session/new` carries (claude-agent-acp 0.74.0, codex-acp 1.6.2); neither
 * adapter accepts the deprecated SSE.
 */
export const CONNECTOR_TRANSPORTS = ['stdio', 'http'] as const;
export type ConnectorTransport = (typeof CONNECTOR_TRANSPORTS)[number];

/**
 * `secretRef` is the person's per-variable choice of keychain over file; its presence is that
 * choice. Rust sets a floor: it writes no new secret into the file (`connectors-plain-secret`).
 */
export interface ConnectorValueEntry {
  name: string;
  /** A literal. */
  value?: string;
  /** The keychain account holding the value. Present exactly when the keychain holds this one. */
  secretRef?: string;
  /**
   * The file holds a plaintext value for a credential-shaped name, which Rust does not tell; this
   * flag exists so the screen can say what happened.
   */
  secretLiteral?: boolean;
  /**
   * The file holds a secret in plain text and its server still starts. `value` is then shown only to a
   * person who asks to read it. Without one, a keychain place wins over what the file holds.
   */
  exposed?: boolean;
  /** Rust writes no new value in plain text under this name. */
  secretName?: boolean;
}

export interface ConnectorRecord {
  /** Stable across renames, so a keychain reference survives the person retitling the server. */
  id: string;
  /** The name the agent will see. */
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
  /** Which row of the file this was, for a change made on it; none for a server not in the file yet. */
  rowVersion?: string;
  /** The digest Rust makes of what runs, which is what an approval keeps. */
  line?: string;
  /** The folder whose file holds it, where Rust looks it up as a conversation begins. */
  folder?: string;
  /** What runs shows a secret in its arguments or its address. */
  lineHoldsSecret?: boolean;
}

/** The `origin` of a connector whose form a link from outside Atlas filled in. */
export const INSTALL_LINK_ORIGIN = 'install-link';

/** Keyed by the record's id, not its name, so a rename does not orphan the token. */
export function connectorSecretRef(connectorId: string, variableName: string): string {
  return `connector:${connectorId}:${variableName}`;
}

/**
 * A reference naming another connector's entry would put that token in this line. Rust starts no such
 * server either (`vault-records/src/connectors/to_start.rs`).
 */
export function ownsSecretRef(connectorId: string, entry: ConnectorValueEntry): boolean {
  return entry.secretRef === connectorSecretRef(connectorId, entry.name);
}

/** Problem codes a record can carry. The sentence for each lives in `messages/<locale>.json`. */
export type ConnectorProblem =
  | 'name-empty'
  | 'name-not-unique'
  | 'name-of-atlas'
  | 'id-not-unique'
  | 'command-missing'
  | 'command-not-absolute'
  | 'url-missing'
  | 'url-not-http'
  | 'url-unreadable'
  | 'url-user-info'
  | 'secret-literal'
  | 'secret-ref-foreign'
  | 'value-missing';

type NameProblem = 'name-empty' | 'name-not-unique' | 'name-of-atlas';

/** Another name settles it. */
export const isOfName = (problem: ConnectorProblem): problem is NameProblem =>
  problem === 'name-empty' || problem === 'name-not-unique' || problem === 'name-of-atlas';

/** As Rust refuses it when a chat opens (`of_the_hand`): the hand's own name, or one whose tools would read as its. */
function isTakenByTheHand(name: string): boolean {
  const inTools = (server: string) => server.toLowerCase().replace(/[^a-z0-9]/g, '_');
  return `${inTools(name)}_`.startsWith(`${inTools(HAND_SERVER_NAME)}_`);
}

/**
 * `command-not-absolute`: the agent's spawned connectors inherit an environment without `PATH`, so a bare
 * `npx` silently attaches no tools.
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
  if (isTakenByTheHand(name)) problems.push('name-of-atlas');
  // The keychain and this computer's approval go by the id, so neither can tell the two apart.
  if (siblings.filter((other) => other.id === record.id).length > 1) problems.push('id-not-unique');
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
  if ([...record.env, ...record.headers].some((entry) => entry.secretLiteral)) {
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
 * What this Mac's allowance covers: everything but the switch and `origin`. Values count, because
 * `NODE_OPTIONS` or a base address changes what runs and where a token goes. An approval keeps only
 * its digest, which Rust tells as `line`; this text may hold a secret and is stored nowhere.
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
