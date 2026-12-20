import { redirect } from '@tanstack/react-router';

import type { AppLocale } from '@/i18n/locales';
import type { AppAddress } from '@/shared/lib/navigation/app-address';
import { RETIRED_SETUP_VIEW } from '@/shared/lib/navigation/screen-searches';

/** The keys a Harness › Setup address carried, each the Agents page's own. */
const SETUP_KEYS = ['tab', 'mcp', 'install', 'returnTo'] as const;

/**
 * Harness › Setup was agent setup's home on a codebase folder for one release; `/agents` holds it
 * again. A shipped `/architecture?view=setup` link opens the Agents page on the section it named,
 * with its way back to Review. Any other Harness address stays (`null`).
 */
export function retiredSetupViewTarget(search: Record<string, unknown>, hash: string): AppAddress | null {
  if (first(search.view) !== RETIRED_SETUP_VIEW) return null;
  const query: Record<string, string> = {};
  for (const key of SETUP_KEYS) {
    const value = first(search[key]);
    if (value !== undefined) query[key] = value;
  }
  return { to: '/$locale/agents/', search: query, ...(hash === '' ? {} : { hash }) };
}

/** Answers the retired Setup view before Harness renders, replacing its own history entry. */
export function redirectRetiredSetupView(locale: AppLocale, search: Record<string, unknown>, hash: string): void {
  const target = retiredSetupViewTarget(search, hash);
  if (target) throw redirect({ ...target, params: { locale }, replace: true });
}

function first(value: unknown): string | undefined {
  const text = Array.isArray(value) ? value[0] : value;
  return typeof text === 'string' ? text : undefined;
}
