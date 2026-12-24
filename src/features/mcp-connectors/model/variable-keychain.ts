import type { ConnectorRecord, ConnectorValueEntry } from '@/shared/lib/connectors/connector-record';
import type { ConnectorWriteResult } from '@/shared/lib/connectors/connector-store';
import {
  connectorSecretDelete,
  connectorSecretRef,
  connectorSecretSet,
  connectorSecretStatus,
} from '@/shared/lib/connectors/tauri-connector-secrets';

import { forgetSecrets } from './connector-secrets';

export interface MovesToken {
  isShown: (connector: ConnectorRecord) => Promise<boolean>;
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

/**
 * Moves the file's value into the keychain. The keychain cannot give a token back, so one that is
 * there stays, and a refused save takes out only what this wrote.
 */
export async function keepInKeychain(
  connector: ConnectorRecord,
  slot: VariableSlot,
  { name, value }: ConnectorValueEntry,
  { isShown, onUpsert }: MovesToken,
): Promise<KeychainNote> {
  const secretRef = connectorSecretRef(connector.id, name);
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
  return connectorSecretDelete(secretRef).then(() => null, () => 'keychainOccupied' as const);
}

/**
 * The token goes only once the file has let go of it. One the keychain does not delete gets its
 * reference back, so the box stays ticked over a value that is still on this machine.
 */
export async function letGoOfKeychain(
  connector: ConnectorRecord,
  slot: VariableSlot,
  entry: ConnectorValueEntry,
  { onUpsert }: MovesToken,
): Promise<KeychainNote> {
  const saved = await onUpsert(withVariable(connector, slot, { name: entry.name }));
  if (saved?.status !== 'saved') return null;
  if ((await forgetSecrets(connector.id, [entry])).length === 0) return null;
  await onUpsert(connector);
  return 'keychainRefused';
}
