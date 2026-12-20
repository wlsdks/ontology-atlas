import { Navigate } from '@tanstack/react-router';
import { useLocale } from 'use-intl';

import { useLocalVaultState } from '@/entities/vault-session';
import { appLocaleOf } from '@/i18n/locales';
import { setupLivesInHarness } from '@/shared/config/destinations';
import type { HarnessSearch } from '@/shared/lib/navigation/screen-searches';
import { contentsOfFolder } from '@/shared/lib/vault-folder/folder-contents';
import { RouteLoadingFallback } from '@/shared/ui';
import { AgentsPage, type AgentsSearch } from '@/views/agents';

/**
 * The Agents destination. MCP is part of its board, not a tab: `/mcp/` and the app's deep link
 * (`ontology-atlas://mcp?install=…`) resolve to `?tab=mcp`, which opens the board. On a codebase
 * folder every Agents address opens Harness › Setup on the section it names, so the rail holds
 * one Agents tile; a wiki or organization folder, the example and no folder keep this page.
 */
export function AgentsWorkspace({ search }: { search: AgentsSearch }) {
  const vault = useLocalVaultState('example', 'manifest', 'restoreAttempted');
  const locale = appLocaleOf(useLocale());
  // Before the restore answers the folder's shape is unknown: neither screen is drawn yet.
  if (!vault.restoreAttempted && !vault.manifest) return <RouteLoadingFallback />;
  if (!vault.example && vault.manifest && setupLivesInHarness(contentsOfFolder(vault.manifest).shape)) {
    return <Navigate to="/$locale/architecture/" params={{ locale }} search={setupSearch(search)} replace />;
  }
  // No wrapper: `AgentsPage`'s `<main>` must be the shell slot's first child, or a second
  // scroll container hides the slot's scroll from the scroll-end gate.
  return <AgentsPage search={search} />;
}

/** Harness › Setup's query for an Agents address: its section and its way back to Review kept. */
export function setupSearch({ tab, mcp, install, returnTo }: AgentsSearch): HarnessSearch {
  return {
    view: 'setup',
    ...(tab ? { tab } : {}),
    ...(mcp ? { mcp } : {}),
    ...(install ? { install } : {}),
    ...(returnTo ? { returnTo } : {}),
  };
}

/** Setup as Harness draws it: the Agents page without its own title bar. */
export function AgentsSetup({ search }: { search: AgentsSearch }) {
  return <AgentsPage search={search} inHarness />;
}
