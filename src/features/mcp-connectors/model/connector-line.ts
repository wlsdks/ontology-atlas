import { HIDDEN_IN_CONNECTOR_TEXT } from '@/shared/lib/connectors/connector-hidden-character';
import { connectorProblems, ownsSecretRef, type ConnectorProblem, type ConnectorRecord } from '@/shared/lib/connectors/connector-record';

import { isCovered } from './connector-summary';
import type { KeychainAnswer } from './use-connector-secret-presence';

/** What the server's own line starts with: the program it runs, or the address it is reached at. */
export const lineOf = ({ transport, command, url }: ConnectorRecord): string => (transport === 'stdio' ? command : url) ?? '';

export const withLine = (connector: ConnectorRecord, line: string): ConnectorRecord =>
  connector.transport === 'stdio' ? { ...connector, command: line.trim() } : { ...connector, url: line.trim() };

/** The secrets saved for the server, which its next line is given as well: all but one the keychain has said it does not hold. */
export function secretsGiven(connector: ConnectorRecord, keychain: ReadonlyMap<string, KeychainAnswer>): string[] {
  return (connector.transport === 'stdio' ? connector.env : connector.headers)
    .filter((entry) => typeof entry.secretRef === 'string'
      ? ownsSecretRef(connector.id, entry) && keychain.get(entry.secretRef) !== 'missing'
      : isCovered(entry))
    .map(({ name }) => name);
}

export type LineProblem = Extract<ConnectorProblem, `command-${string}` | `url-${string}` | 'secret-literal'> | 'hidden-character';

const isOfLine = (problem: ConnectorProblem): problem is Exclude<LineProblem, 'hidden-character' | 'secret-literal'> =>
  problem.startsWith('command-') || problem.startsWith('url-');

/** Why the server would not run with this line, or why it cannot be changed yet. */
export function lineProblem(connector: ConnectorRecord, line: string): LineProblem | null {
  if (HIDDEN_IN_CONNECTOR_TEXT.test(line)) return 'hidden-character';
  const problem = connectorProblems(withLine(connector, line)).find(isOfLine);
  if (problem) return problem;
  // A save writes the server without a token the file holds in plain text, so that goes to the keychain first.
  const wouldDropToken = [...connector.env, ...connector.headers].some((entry) => entry.secretLiteral);
  return wouldDropToken && line.trim() !== lineOf(connector).trim() ? 'secret-literal' : null;
}
