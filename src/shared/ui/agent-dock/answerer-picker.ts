import type { ConnectionProvider } from '@/shared/lib/llm-connection/tauri-secrets';

const DIRECT_PREFIX = 'direct:';

/** A key or local model the dock can switch to, named as the identity block names it. */
export interface DirectAnswerer {
  provider: ConnectionProvider;
  /** The provider's name, or a local model's. */
  label: string;
  /** The identity block's badge word: "API key", "Local model" or "By address". */
  kind: string;
}

export const directAnswererValue = (provider: ConnectionProvider) => `${DIRECT_PREFIX}${provider}`;

export function directProviderOf(value: string): ConnectionProvider | null {
  return value.startsWith(DIRECT_PREFIX) ? (value.slice(DIRECT_PREFIX.length) as ConnectionProvider) : null;
}
