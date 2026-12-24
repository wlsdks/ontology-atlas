import type { ConnectorRecord, ConnectorValueEntry } from '@/shared/lib/connectors/connector-record';
import type { ServiceMarkSubject } from '@/shared/ui';

/** `command arg arg` or the URL: what will actually run, every character of it. */
export function whatRuns(connector: ConnectorRecord): string {
  if (connector.transport === 'http') return (connector.url ?? '').trim();
  return [(connector.command ?? '').trim(), ...connector.args].join(' ');
}

/** What decides the row's service mark: only the half this connector uses. */
export function markSubject({ transport, url, command, args }: {
  transport: string;
  url?: string | null;
  command?: string | null;
  args: readonly string[];
}): ServiceMarkSubject {
  return transport === 'stdio' ? { command, args } : { url };
}

export function connectorDestination(connector: ConnectorRecord): string {
  if (connector.transport !== 'http') return whatRuns(connector);
  try {
    return new URL(connector.url ?? '').host;
  } catch {
    return (connector.url ?? '').trim();
  }
}

/** A value the screen covers until the person asks for it, for it looks like a secret. */
export function isCovered({ exposed, value }: ConnectorValueEntry): boolean {
  return exposed === true && value !== undefined;
}

export function coversValue({ env, headers }: ConnectorRecord): boolean {
  return [...env, ...headers].some(isCovered);
}
