import type { ConnectorRecord } from '@/shared/lib/connectors/connector-record';
import type { ServiceMarkSubject } from '@/shared/ui';

/** `command arg arg` or the URL: what will actually run, in one line. */
export function whatRuns(connector: ConnectorRecord): string {
  if (connector.transport === 'http') return (connector.url ?? '').trim();
  return [connector.command ?? '', ...connector.args].join(' ').trim();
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

/**
 * The variable names a waiting connector would pass when allowed, each as the person should read
 * it: a keychain reference by label only, a literal as `name=value` with the secret in it masked, a
 * bare name as itself.
 */
export function connectorPasses(
  connector: ConnectorRecord,
  keychainLabel: (name: string) => string,
): string[] {
  return [...connector.env, ...connector.headers].map((entry) =>
    typeof entry.secretRef === 'string'
      ? keychainLabel(entry.name)
      : typeof entry.value === 'string'
        ? `${entry.name}=${entry.exposed ? (entry.shown ?? '••••') : entry.value}`
        : entry.name,
  );
}

/** The variables a value of which `connectorPasses` hides, or a part of it. */
export function hiddenInPasses(connector: ConnectorRecord): string[] {
  return [...connector.env, ...connector.headers]
    .filter(({ exposed, value, shown }) => exposed && value !== undefined && shown !== value)
    .map(({ name }) => name);
}
