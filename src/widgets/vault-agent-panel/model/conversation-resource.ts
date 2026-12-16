import type { ConnectionProvider } from '@/shared/lib/llm-connection/tauri-secrets';

/**
 * One string per place this conversation reads from and sends to: the folder, the provider and,
 * for an address, its model and URL. A turn stops and its tool server goes when it changes, and the
 * consent sheet asks again, since what it named is no longer what would be sent.
 */
export function conversationResourceKey({
  vaultPath,
  provider,
  localEndpoint,
}: {
  vaultPath: string | null;
  provider: ConnectionProvider | null;
  localEndpoint: { baseUrl: string; model: string } | null;
}): string {
  return JSON.stringify([vaultPath, provider, localEndpoint?.model, localEndpoint?.baseUrl]);
}
