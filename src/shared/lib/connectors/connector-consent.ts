import { connectorFingerprint, type ConnectorRecord } from './connector-record';
import { readMachineApprovals, recordApproval, type MachineApprovals } from './machine-approvals';

/** By the digest Rust tells; by the text of the line only until `forgetLineTexts` has been over the entry. */
export function approvesLine(approvals: MachineApprovals, folder: string | null, connector: ConnectorRecord): boolean {
  if (connector.line === undefined) return false;
  return [connector.line, connectorFingerprint(connector)]
    .some((line) => approvals.approves('connector', folder, connector.id, line));
}

/** A person's press on the row the screen shows. */
export function allowConnector(folder: string | null, { id, line }: ConnectorRecord): boolean {
  return line !== undefined && recordApproval('connector', folder, id, line);
}

/** All that a session would run, so not the name. A token typed into the file is told as a mark, never as its text. */
const whatRuns = (connector: ConnectorRecord): string => JSON.stringify([
  connectorFingerprint({ ...connector, name: '' }),
  [...connector.env, ...connector.headers].map(({ secretLiteral }) => secretLiteral ?? false),
]);

/**
 * The one way a permission passes to another line: asked by the store in the turn of the change, with
 * the very row that was replaced and the one that took its place. Only another name passes it on.
 */
export function settleConsent(folder: string | null, replaced: ConnectorRecord, now: ConnectorRecord): void {
  if (replaced.line === now.line || !approvesLine(readMachineApprovals(), folder, replaced)) return;
  if (whatRuns(replaced) === whatRuns(now)) allowConnector(folder, now);
}
