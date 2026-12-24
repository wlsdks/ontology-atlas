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

/** The variable names whose token goes with this connector, for the removal warning: no `other` row names it. */
export function ownedSecretNames(connector: ConnectorRecord, others: readonly ConnectorRecord[] = []): string[] {
  const used = new Set(others.flatMap(({ env, headers }) => [...env, ...headers]).map(({ secretRef }) => secretRef));
  return [...connector.env, ...connector.headers]
    .filter((entry) => ownsSecretRef(connector.id, entry) && !used.has(entry.secretRef))
    .map((entry) => entry.name);
}

const turns = new Map<string, Promise<unknown>>();

/** Presses on one keychain place run one after another, whichever screen they come from. */
export function inTurn<Answer>(place: string, press: () => Promise<Answer>): Promise<Answer> {
  const mine = (turns.get(place) ?? Promise.resolve()).then(press, press);
  turns.set(place, mine);
  const leave = () => {
    if (turns.get(place) === mine) turns.delete(place);
  };
  mine.then(leave, leave);
  return mine;
}

/** What the open folder's file names now; null when that is not known. */
export type PlacesNamed = () => Promise<ReadonlySet<string> | null>;

/** What may still use a token this folder lets go of. */
export interface TokenUses {
  placesNamed: PlacesNamed;
  /** A copy of the folder has the same ids, and one keychain item stands behind both. */
  isAllowedElsewhere: (connectorId: string) => boolean;
}

/**
 * The only way a token leaves the keychain, called in its place's turn once the file was saved or its
 * save refused: only while nothing in the file names the place and no other folder on this Mac was
 * allowed to use it. With `wrote` it takes back what this very press put into an empty place, which was
 * no other folder's. `refused` when it is still there and should not be.
 */
export async function forgetToken(
  connectorId: string,
  place: string,
  { placesNamed, isAllowedElsewhere }: TokenUses,
  wrote?: string,
): Promise<'gone' | 'kept' | 'refused'> {
  const named = await placesNamed();
  if (named === null) return 'refused';
  if (named.has(place) || (wrote === undefined && isAllowedElsewhere(connectorId))) return 'kept';
  return connectorSecretDelete(place, wrote).then(
    (status) => (status?.stored ? 'kept' : 'gone'),
    () => 'refused',
  );
}

/**
 * Forgets the tokens of a server that is gone, or an orphaned token stays on the machine. Every delete
 * is tried and none stops the others; the references the keychain refused come back, so the screen can
 * say which token is still on this computer. Only its own: a shared row may name another's.
 */
export async function forgetSecrets(
  connectorId: string,
  entries: readonly ConnectorValueEntry[],
  uses: TokenUses,
): Promise<string[]> {
  const references = [...new Set(ownRefs(connectorId, entries))];
  const outcomes = await Promise.all(references.map((place) => inTurn(place, () => forgetToken(connectorId, place, uses))));
  return references.filter((_, index) => outcomes[index] === 'refused');
}
