import { useEffect, useLayoutEffect } from 'react';

import { isLocalEndpointReady, readLocalEndpoint, subscribeLocalEndpointChange } from '@/shared/lib/llm-connection/local-endpoint';
import { LOCAL_PROVIDER, secretStatus, subscribeSecretChange } from '@/shared/lib/llm-connection/tauri-secrets';
import { onFolderForgetting } from '@/shared/lib/vault-folder/vault-index/tauri-vault-index';

import { connectionKey, conversations } from './conversation-store';

async function withdrawIfKeyIsGone(folder: string): Promise<void> {
  const { connection } = conversations.read(folder);
  if (!connection || connection.provider === LOCAL_PROVIDER) return;
  // eslint-disable-next-line no-restricted-syntax -- a keychain that cannot be read does not say the key is gone; the next send reads it again
  const status = await secretStatus(connection.provider).catch(() => null);
  if (status?.stored === false && conversations.read(folder).connection?.provider === connection.provider) conversations.withdraw(folder);
}

function withdrawIfAddressIsGone(folder: string): void {
  const { connection } = conversations.read(folder);
  if (connection?.provider !== LOCAL_PROVIDER) return;
  const { baseUrl, model } = readLocalEndpoint();
  const now = isLocalEndpointReady({ baseUrl, model }) ? { provider: LOCAL_PROVIDER, localEndpoint: { baseUrl, model } } as const : null;
  if (connectionKey(now) !== connectionKey(connection)) conversations.withdraw(folder);
}

/**
 * Ends a conversation's turn once what it stands on is taken back, whatever screen that happens on:
 * another folder is opened, the folder leaves the list, the key is cleared, or the typed address
 * is removed or changed. The page that started the turn may be gone, so this lives with the app.
 */
export function useConversationPermissions(openFolder: string | null): void {
  useLayoutEffect(() => conversations.withdrawAllBut(openFolder), [openFolder]);
  useEffect(() => {
    if (!openFolder) return;
    const stops = [
      subscribeSecretChange(() => void withdrawIfKeyIsGone(openFolder)),
      subscribeLocalEndpointChange(() => withdrawIfAddressIsGone(openFolder)),
    ];
    return () => { for (const stop of stops) stop(); };
  }, [openFolder]);
  useEffect(() => onFolderForgetting(conversations.forget), []);
  useEffect(() => conversations.reset, []);
}
