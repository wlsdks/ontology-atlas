import { approvesLine } from '@/shared/lib/connectors/connector-consent';
import type { ConnectorRecord } from '@/shared/lib/connectors/connector-record';
import { createVaultFileConnectorStore } from '@/shared/lib/connectors/connector-store';
import { readMachineApprovals } from '@/shared/lib/connectors/machine-approvals';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

/** The folder's servers and what this computer allows of them, both as they are now. */
export async function readVaultConnectors(handle: FileSystemDirectoryHandle): Promise<{
  connectors: readonly ConnectorRecord[];
  allowedHere: (connector: ConnectorRecord) => boolean;
}> {
  const { connectors } = await createVaultFileConnectorStore(handle).read();
  const approvals = readMachineApprovals();
  const folder = getTauriVaultRootPath(handle) ?? null;
  return { connectors, allowedHere: (connector) => approvesLine(approvals, folder, connector) };
}
