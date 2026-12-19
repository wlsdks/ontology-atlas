import {
  ownsSecretRef,
  type ConnectorRecord,
  type ConnectorValueEntry,
} from '@/shared/lib/connectors/connector-record';
import { connectorSecretDelete } from '@/shared/lib/connectors/tauri-connector-secrets';

export function ownRefs(connectorId: string, entries: readonly ConnectorValueEntry[]): string[] {
  return entries
    .filter((entry) => ownsSecretRef(connectorId, entry))
    .map((entry) => entry.secretRef!);
}

/** The variable names whose keychain token this connector owns, for the removal warning. */
export function ownedSecretNames(connector: ConnectorRecord): string[] {
  return [...connector.env, ...connector.headers]
    .filter((entry) => ownsSecretRef(connector.id, entry))
    .map((entry) => entry.name);
}

/**
 * Forgets the keychain tokens a connector's variables pointed at, or an orphaned token stays on the machine. Every delete is tried and none stops the others, so a refusing keychain does not stop the removal; the references it refused come back, so the screen can say which token is still on this computer.
 * Only its own entries: a shared row naming another connector's reference must not delete that token.
 */
export async function forgetSecrets(connectorId: string, entries: readonly ConnectorValueEntry[]): Promise<string[]> {
  const references = ownRefs(connectorId, entries);
  const outcomes = await Promise.allSettled(references.map((reference) => connectorSecretDelete(reference)));
  return references.filter((_, index) => outcomes[index]!.status === 'rejected');
}
