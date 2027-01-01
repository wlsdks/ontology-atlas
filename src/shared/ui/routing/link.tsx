import { Link as RouterLink, useRouter, type LinkComponent } from '@tanstack/react-router';
import { useContext, type MouseEvent } from 'react';

import { stripLocalePrefix } from '@/shared/lib/navigation/nav-destination';
import { isInsidePane, linkPressSwapsPane, PaneNavigationContext } from '@/shared/lib/navigation/pane-link';
import { isTauriVaultRuntime } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

/**
 * The router's `Link` with the three things this app adds to every in-app link, which the router has no
 * option for:
 *
 * - Its address is written from `/$locale`, so the language of the screen carries over and `params`
 *   names a locale only to change it.
 * - In a plain browser a press is a page load (`reloadDocument`): each public page is its own
 *   prerendered document and carries what only its own document holds. In the installed app it is a
 *   router move.
 * - A press inside the pane that leads to another screen crossfades the pane, as a rail press does.
 *   The caller's own handler runs first, as on any link; when it lets the press through, the router's
 *   move runs inside the crossfade instead of at once.
 */
export const Link: LinkComponent<'a', '/$locale'> = (props) => {
  const router = useRouter();
  const pane = useContext(PaneNavigationContext);
  const { onClick } = props as { onClick?: (event: MouseEvent<HTMLAnchorElement>) => void };
  const press = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (!pane) return;
    const anchor = event.currentTarget;
    const href = anchor.getAttribute('href') ?? '';
    const swaps = linkPressSwapsPane(
      {
        defaultPrevented: event.defaultPrevented,
        button: event.button,
        modified: event.metaKey || event.ctrlKey || event.shiftKey || event.altKey,
        target: anchor.target,
        download: anchor.hasAttribute('download'),
        insidePane: isInsidePane(anchor),
      },
      stripLocalePrefix(href),
      pane.pathname,
    );
    if (!swaps) return;
    // Stops the router's own press handler; the move is made inside the crossfade instead.
    event.preventDefault();
    pane.crossfadeTo(href, () => void router.navigate({ href, state: props.state, replace: props.replace, resetScroll: props.resetScroll }));
  };
  // The same props with the press handler replaced; TypeScript cannot follow a spread of the generic props.
  const pressed = { ...props, onClick: press } as typeof props;
  return <RouterLink from="/$locale" reloadDocument={!isTauriVaultRuntime()} {...pressed} />;
};
