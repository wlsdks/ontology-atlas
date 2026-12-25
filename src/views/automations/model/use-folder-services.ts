import { useMemo } from 'react';

import { useLocalVaultState } from '@/entities/vault-session';
import { useVaultConnectors } from '@/features/mcp-connectors';
import { selectOpenVaultHandle } from '@/shared/lib/vault-folder/select-open-vault-handle';

import type { ServiceList } from './usable-services';

/** The open folder's connected services, read with the screen that offers them, so one just allowed is there. */
export function useFolderServices(): ServiceList {
  const vault = useLocalVaultState('handle', 'status');
  const { status, connectors, isOnHere } = useVaultConnectors(selectOpenVaultHandle(vault.status, vault.handle));
  return useMemo(() => {
    if (status !== 'ready') return { status: status === 'loading' ? 'reading' : 'unread' };
    return {
      status: 'read',
      rows: connectors.map((connector) => ({
        id: connector.id,
        name: connector.name,
        here: isOnHere(connector) ? 'on' : connector.enabled ? 'waiting' : 'off',
      })),
    };
  }, [connectors, isOnHere, status]);
}
