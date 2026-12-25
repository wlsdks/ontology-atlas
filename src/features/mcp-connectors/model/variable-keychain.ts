import {
  ownsSecretRef,
  type ConnectorRecord,
  type ConnectorValueEntry,
} from '@/shared/lib/connectors/connector-record';
import type { ConnectorEdit, ConnectorWriteResult } from '@/shared/lib/connectors/connector-store';
import {
  connectorSecretRef,
  connectorSecretSet,
  connectorSecretStatus,
} from '@/shared/lib/connectors/tauri-connector-secrets';

import { forgetToken, inTurn, type TokenUses } from './connector-secrets';

export interface MovesToken extends TokenUses {
  isShown: (connector: ConnectorRecord) => Promise<boolean>;
  /** Says a refusal itself. */
  onEdit: (connector: ConnectorRecord, to: ConnectorEdit) => Promise<ConnectorWriteResult | null>;
}

export type VariableSlot = 'env' | 'headers';

/** What the variable's own line has to say, or null. */
export type KeychainNote = 'keychainRefused' | 'keychainOccupied' | null;

/** Puts `next` where `shown` stands, and nothing over what another press has made of the variable. */
export const withVariable = (slot: VariableSlot, shown: ConnectorValueEntry, next: ConnectorValueEntry): ConnectorEdit => (now) => {
  const held = now[slot].find(({ name }) => name === shown.name);
  if (held?.value !== shown.value || held?.secretRef !== shown.secretRef) return null;
  return { ...now, [slot]: now[slot].map((entry) => (entry === held ? next : entry)) };
};

/** A save of the server as it stands, which leaves out what the file should not hold. */
export const asItStands: ConnectorEdit = (now) => now;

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
  entry: ConnectorValueEntry,
  { isShown, onEdit, ...uses }: MovesToken,
): Promise<KeychainNote> {
  const { name, value } = entry;
  const secretRef = connectorSecretRef(connector.id, name);
  return inTurn(secretRef, async () => {
    if (value) {
      if (!(await isShown(connector))) {
        // Refused, which says that the server changed and shows what it is now.
        await onEdit(connector, asItStands);
        return null;
      }
      try {
        if ((await connectorSecretStatus(secretRef))?.stored) return 'keychainOccupied';
        await connectorSecretSet(secretRef, value);
      } catch {
        return 'keychainRefused';
      }
    }
    const saved = await onEdit(connector, withVariable(slot, entry, { name, secretRef }));
    if (!value || saved?.status === 'saved') return null;
    return (await forgetToken(connector.id, secretRef, uses, value)) === 'refused' ? 'keychainOccupied' : null;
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
  { onEdit, ...uses }: MovesToken,
): Promise<KeychainNote> {
  const emptied = { name: entry.name };
  const letGo = async () => (await onEdit(connector, withVariable(slot, entry, emptied)))?.status === 'saved';
  if (!ownsSecretRef(connector.id, entry)) {
    await letGo();
    return null;
  }
  const place = entry.secretRef!;
  return inTurn(place, async () => {
    if (!(await letGo()) || (await forgetToken(connector.id, place, uses)) !== 'refused') return null;
    await onEdit(connector, withVariable(slot, emptied, entry));
    return 'keychainRefused';
  });
}
