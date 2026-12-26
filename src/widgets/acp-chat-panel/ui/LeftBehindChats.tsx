import { useEffect, useMemo, useRef } from 'react';

import { useLocalVaultActions, useLocalVaultState } from '@/entities/vault-session';
import { useLeftBehind } from '@/features/acp-session';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { agentDisplayName } from '@/shared/lib/agent-activity/agent-display-name';
import { createVaultAcpWorkReceiptStore } from '@/shared/lib/meaning-transition/acp-work-receipt';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

import { keptPanels } from '../model/kept-panels';
import { mapConversationKey } from '../model/map-conversation';
import { useVaultServers } from '../model/use-vault-servers';
import type { AcpChatPanelBodyProps } from './AcpChatPanelBody';

/**
 * The map's chats whose agent went on in the app while the page was loaded again. Whatever screen
 * opened, each is kept as one put away, so Running and Needs you have it and the map shows it again.
 */
export function LeftBehindChats() {
  const { handle, restoreAttempted, status } = useLocalVaultState('handle', 'restoreAttempted', 'status');
  const isOpening = !restoreAttempted || status === 'opening' || status === 'loading';
  const folder = status === 'loaded' ? handle : null;
  const left = useLeftBehind(folder && (getTauriVaultRootPath(folder) ?? null), isOpening);
  return folder && left.map(({ conversation, runtime, vaultPath }) => (
    <LeftBehindChat key={conversation} runtimeId={runtime} vaultRoot={vaultPath} folder={folder} />
  ));
}

function LeftBehindChat({ runtimeId, vaultRoot, folder }: { runtimeId: string; vaultRoot: string; folder: FileSystemDirectoryHandle }) {
  const { refresh } = useLocalVaultActions();
  const { mcpServers, agentServer } = useVaultServers(vaultRoot, runtimeId);
  const records = useMemo(() => createVaultAcpWorkReceiptStore(folder), [folder]);
  const isServerKnown = agentServer.launch !== null || agentServer.reason !== null;
  const isKept = useRef(false);
  useEffect(() => {
    if (!isServerKnown || isKept.current) return;
    isKept.current = true;
    const props: AcpChatPanelBodyProps = {
      runtimeId, vaultRoot, mcpServers,
      runtimeLabel: agentDisplayName(runtimeId) ?? runtimeId,
      mapsTheRest: true,
      askDoor: DESTINATION_ADDRESS.map,
      resumeLatest: true,
      onWorkReceipt: (receipt) => void records.append(receipt).then(() => refresh()),
    };
    keptPanels.keepLeftBehind(mapConversationKey(vaultRoot, runtimeId), props);
  }, [isServerKnown, mcpServers, records, refresh, runtimeId, vaultRoot]);
  return null;
}
