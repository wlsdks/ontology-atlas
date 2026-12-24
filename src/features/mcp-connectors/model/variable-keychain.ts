import {
  ownsSecretRef,
  type ConnectorRecord,
  type ConnectorValueEntry,
} from '@/shared/lib/connectors/connector-record';
import type { ConnectorWriteResult } from '@/shared/lib/connectors/connector-store';
import {
  connectorSecretRef,
  connectorSecretSet,
  connectorSecretStatus,
} from '@/shared/lib/connectors/tauri-connector-secrets';

import { forgetToken, inTurn, type PlacesNamed } from './connector-secrets';

export interface MovesToken {
  isShown: (connector: ConnectorRecord) => Promise<boolean>;
  placesNamed: PlacesNamed;
  /** Says a refusal itself. */
  onUpsert: (connector: ConnectorRecord) => Promise<ConnectorWriteResult | null>;
}

export type VariableSlot = 'env' | 'headers';

/** What the variable's own line has to say, or null. */
export type KeychainNote = 'keychainRefused' | 'keychainOccupied' | null;

export function withVariable(
  connector: ConnectorRecord,
  slot: VariableSlot,
  next: ConnectorValueEntry,
): ConnectorRecord {
  return { ...connector, [slot]: connector[slot].map((entry) => (entry.name === next.name ? next : entry)) };
}

/** A name that stands twice in one list: which of the two a change means, nobody can say. */
export function namesTwice({ env, headers }: ConnectorRecord): string[] {
  const twice = (entries: readonly ConnectorValueEntry[]) =>
    entries.map(({ name }) => name).filter((name, index, names) => names.indexOf(name) !== index);
  return [...new Set([...twice(env), ...twice(headers)])];
}

/** Moves the file's value into the keychain. That cannot give a token back, so one that is there stays. */
export function keepInKeychain(
  connector: ConnectorRecord,
  slot: VariableSlot,
  { name, value }: ConnectorValueEntry,
  { isShown, placesNamed, onUpsert }: MovesToken,
): Promise<KeychainNote> {
  const secretRef = connectorSecretRef(connector.id, name);
  return inTurn(secretRef, async () => {
    if (value) {
      if (!(await isShown(connector))) {
        // Refused, which says that the server changed and shows what it is now.
        await onUpsert(connector);
        return null;
      }
      try {
        if ((await connectorSecretStatus(secretRef))?.stored) return 'keychainOccupied';
        await connectorSecretSet(secretRef, value);
      } catch {
        return 'keychainRefused';
      }
    }
    const saved = await onUpsert(withVariable(connector, slot, { name, secretRef }));
    if (!value || saved?.status === 'saved') return null;
    return (await forgetToken(secretRef, placesNamed, value)) === 'refused' ? 'keychainOccupied' : null;
  });
}

/**
 * The token goes only once the file has let go of it. One the keychain does not delete gets its
 * reference back, so the box stays ticked over a value that is still on this machine.
 */
export async function letGoOfKeychain(
  connector: ConnectorRecord,
  slot: VariableSlot,
  entry: ConnectorValueEntry,
  { placesNamed, onUpsert }: MovesToken,
): Promise<KeychainNote> {
  const letGo = async () => (await onUpsert(withVariable(connector, slot, { name: entry.name })))?.status === 'saved';
  if (!ownsSecretRef(connector.id, entry)) {
    await letGo();
    return null;
  }
  const place = entry.secretRef!;
  return inTurn(place, async () => {
    if (!(await letGo()) || (await forgetToken(place, placesNamed)) !== 'refused') return null;
    await onUpsert(connector);
    return 'keychainRefused';
  });
}
