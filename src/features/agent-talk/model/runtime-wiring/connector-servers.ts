/** Names the enabled connectors a conversation is handed; what each one starts Rust reads from the folder's file. Only runtimes known to ask (`runtimeCarriesConnectors`) carry them; `atlas-vault` is a refused name. */
import type { HandedConnector } from '@/shared/contract/task-asks';
import { connectorProblems, type ConnectorRecord } from '@/shared/lib/connectors/connector-record';

import { runtimeCarriesConnectors } from './runtime-gate';
import { VAULT_MCP_SERVER_NAME } from './vault-mcp-server';

type ConnectorAllowedHere = (connector: ConnectorRecord) => boolean;

/** In stored order. A record with a problem is left out: a bare command or empty URL makes a session whose tools are silently missing, which reads like Atlas failing. */
export function connectorAcpServers(
  connectors: readonly ConnectorRecord[],
  /** Omitted or unmeasured attaches nothing rather than attaching blind (`runtimeCarriesConnectors`). */
  runtimeId: string | null | undefined,
  allowedHere: ConnectorAllowedHere,
): HandedConnector[] {
  if (!runtimeCarriesConnectors(runtimeId)) return [];
  return attachable(connectors, allowedHere).flatMap(({ folder, name, line }) =>
    folder === undefined || line === undefined ? [] : [{ folder, name: name.trim(), line }]);
}

function attachable(
  connectors: readonly ConnectorRecord[],
  allowedHere: ConnectorAllowedHere,
): ConnectorRecord[] {
  const seen = new Set<string>([VAULT_MCP_SERVER_NAME]);
  const out: ConnectorRecord[] = [];
  for (const connector of connectors) {
    if (!connector.enabled || !allowedHere(connector)) continue;
    const name = connector.name.trim();
    // The vault server's name is taken; a connector under it would replace the person's own map. Two connectors sharing a
    // name are both refused by `connectorProblems`: picking one would be picking for the person.
    if (seen.has(name)) continue;
    if (connectorProblems(connector, connectors).length > 0) continue;
    seen.add(name);
    out.push(connector);
  }
  return out;
}
