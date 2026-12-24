import { useEffect, useLayoutEffect } from 'react';

import { isLocalEndpointReady, readLocalEndpoint, subscribeLocalEndpointChange } from '@/shared/lib/llm-connection/local-endpoint';
import { LOCAL_PROVIDER, subscribeSecretChange, type SecretChange } from '@/shared/lib/llm-connection/tauri-secrets';
import { onFolderForgetting } from '@/shared/lib/vault-folder/vault-index/tauri-vault-index';

import { connectionKey, conversations } from './conversation-store';

function withdrawIfKeyIsGone(folder: string, { provider, cleared }: SecretChange): void {
  if (cleared && conversations.read(folder).connection?.provider === provider) conversations.withdraw(folder);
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
      subscribeSecretChange((change) => withdrawIfKeyIsGone(openFolder, change)),
      subscribeLocalEndpointChange(() => withdrawIfAddressIsGone(openFolder)),
    ];
    return () => { for (const stop of stops) stop(); };
  }, [openFolder]);
  useEffect(() => onFolderForgetting(conversations.forget), []);
  useEffect(() => conversations.reset, []);
}
