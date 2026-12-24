import { HIDDEN_IN_CONNECTOR_TEXT } from '@/shared/lib/connectors/connector-hidden-character';
import { connectorProblems, type ConnectorProblem, type ConnectorRecord } from '@/shared/lib/connectors/connector-record';

/** What the server's own line starts with: the program it runs, or the address it is reached at. */
export const lineOf = ({ transport, command, url }: ConnectorRecord): string => (transport === 'stdio' ? command : url) ?? '';

export const withLine = (connector: ConnectorRecord, line: string): ConnectorRecord =>
  connector.transport === 'stdio' ? { ...connector, command: line.trim() } : { ...connector, url: line.trim() };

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
