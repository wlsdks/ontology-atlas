import type { AnchorHTMLAttributes } from 'react';

import { textOfAddress, type AppAddress } from '@/shared/lib/navigation/app-address';

type AddressLinkProps = AppAddress & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>;

/** What the router's `Link` reads itself and never hands to the anchor. */
const ROUTER_KEYS = new Set([
  'to', 'search', 'hash', 'params', 'from', 'replace', 'resetScroll', 'hashScrollIntoView', 'viewTransition',
  'ignoreBlocker', 'reloadDocument', 'state', 'mask', 'activeOptions', 'preload', 'preloadDelay', 'disabled',
  'unsafeRelative', 'href', 'startTransition', 'activeProps', 'inactiveProps',
]);

/**
 * Stands in for `@/shared/ui/routing/link` in a component test that renders no router:
 * `vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'))`. The anchor's
 * `href` is the address as text without the language (`textOfAddress`), so a test reads which screen
 * and query a link opens; a test about the press itself renders under `renderInAppRouter`.
 */
export function Link(props: AddressLinkProps) {
  const anchor = Object.fromEntries(Object.entries(props).filter(([key]) => !ROUTER_KEYS.has(key)));
  return <a {...anchor} href={textOfAddress(props)} />;
}
