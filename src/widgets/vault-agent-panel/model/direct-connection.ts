import type { LocalEndpointSettings } from '@/shared/lib/llm-connection/local-endpoint';
import { isLoopbackAuthority } from '@/shared/lib/llm-connection/loopback';
import { LOCAL_PROVIDER, type ConnectionProvider, type SecretProvider } from '@/shared/lib/llm-connection/tauri-secrets';

import { connectionHost } from './connection-host';

/**
 * What answers in this dock, as the identity block names it. A vendor's model is not known to the
 * panel (the runner holds it), so only a local model carries one; `onThisComputer` decides whether
 * the note may say "no further".
 */
export type DirectConnection =
  | { kind: 'none' }
  | { kind: 'key'; provider: SecretProvider; host: string }
  | { kind: 'local'; host: string; model: string; onThisComputer: boolean };

export function directConnection(
  provider: ConnectionProvider | null,
  localEndpoint: LocalEndpointSettings | null,
): DirectConnection {
  if (!provider) return { kind: 'none' };
  const host = connectionHost(provider, localEndpoint);
  if (provider === LOCAL_PROVIDER) {
    return { kind: 'local', host, model: localEndpoint?.model ?? '', onThisComputer: isLoopbackAuthority(host) };
  }
  return { kind: 'key', provider, host };
}

