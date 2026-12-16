import { definePreference } from '@/shared/lib/preferences/preference-storage/define-preference';

import { LOCAL_PROVIDER, SECRET_PROVIDERS, type ConnectionProvider } from './tauri-secrets';

/** The person's coding agent (ACP); which one is the folder's remembered tool. */
export const CODING_AGENT_ANSWERER = 'coding-agent';
/** No choice made: the coding agent when ready, else the first direct connection. */
export const AUTOMATIC_ANSWERER = 'automatic';

/** Who answers in the map's agent dock. */
export type DockAnswerer = typeof CODING_AGENT_ANSWERER | ConnectionProvider;

/**
 * The answerer the person last picked in the dock, on this computer: keys and the local model are
 * this computer's, not a folder's. A stored choice that is no longer set up is passed over.
 */
export const dockAnswererPreference = definePreference({
  key: 'ontology-atlas:dock-answerer',
  values: [AUTOMATIC_ANSWERER, CODING_AGENT_ANSWERER, LOCAL_PROVIDER, ...SECRET_PROVIDERS],
  fallback: AUTOMATIC_ANSWERER,
});

/**
 * The answerer the dock uses. A chosen one wins while it is available; otherwise the default rule:
 * the coding agent when ready, else the first direct connection. `directProviders` is null while
 * the keychain is still being read, and a chosen direct connection is then held rather than
 * dropped, so the dock does not flip at start.
 */
export function resolveDockAnswerer({
  chosen,
  codingAgentReady,
  directProviders,
}: {
  chosen: string;
  codingAgentReady: boolean;
  directProviders: readonly ConnectionProvider[] | null;
}): DockAnswerer | null {
  if (chosen === CODING_AGENT_ANSWERER && codingAgentReady) return CODING_AGENT_ANSWERER;
  const chosenDirect = isConnectionProvider(chosen) ? chosen : null;
  if (chosenDirect && (directProviders === null || directProviders.includes(chosenDirect))) return chosenDirect;
  if (codingAgentReady) return CODING_AGENT_ANSWERER;
  return directProviders?.[0] ?? null;
}

function isConnectionProvider(value: string): value is ConnectionProvider {
  return value === LOCAL_PROVIDER || (SECRET_PROVIDERS as readonly string[]).includes(value);
}
