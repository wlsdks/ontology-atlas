import type { ConnectorRecord } from '@/shared/lib/connectors/connector-record';

/** Which row this is after the list is read again: its id, and how many rows with that id stand before it. */
export function connectorPlace(connectors: readonly ConnectorRecord[], connector: ConnectorRecord): string {
  const before = connectors.slice(0, connectors.indexOf(connector)).filter(({ id }) => id === connector.id);
  return `${before.length} ${connector.id}`;
}
