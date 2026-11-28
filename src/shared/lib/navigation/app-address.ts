import type { LinkOptions, RegisteredRouter, ToPathOption } from '@tanstack/react-router';

import { parseSearch, stringifySearch } from './atlas-search';

/** Every route path of the app below the language segment, as the compiler knows it from the route tree. */
export type AppRoutePath = Extract<ToPathOption<RegisteredRouter, '/', undefined>, `/$locale/${string}`>;

/**
 * An address inside the app, held as data: a route path the compiler checks, its query and hash. It is
 * what `Link` and `useNavigate` take, so a typo in a path does not compile. The language is the screen's
 * own unless `params` names another.
 */
export type AppAddress = LinkOptions<RegisteredRouter, '/$locale', AppRoutePath>;

type AddressSearch = Record<string, string | readonly string[] | undefined>;

/** The query an address writes, when it writes one as an object rather than deriving it from the current one. */
export function addressSearch(address: AppAddress): AddressSearch {
  const { search } = address;
  return typeof search === 'object' && search !== null ? search : {};
}

/** The same address with more keys in its query; a key given here replaces the address's own. */
export function withSearch(address: AppAddress, search: Readonly<Record<string, string>>): AppAddress {
  return { ...address, search: { ...addressSearch(address), ...search } };
}

/**
 * The screen an address opens, as a path without the language (`/library/`), for the code that compares
 * screens rather than navigating: the active destination, and whether a move keeps the screen on show.
 */
export function screenPathOf(address: AppAddress): string {
  return (address.to ?? '/').replace('/$locale', '') || '/';
}

/**
 * An in-app address that arrives as text, written without the language (`/docs/?slug=a#h`): a
 * `returnTo` query, a return address kept from an earlier screen, a link inside a Markdown document.
 * It becomes data here, the one place a path is taken on trust rather than checked by the compiler;
 * every address the code writes itself is typed from the start.
 */
export function addressOfText(text: string): AppAddress {
  const target = new URL(text, 'http://atlas.invalid');
  const pathname = target.pathname.endsWith('/') ? target.pathname : `${target.pathname}/`;
  return {
    to: (pathname === '/' ? '/$locale/' : `/$locale${pathname}`) as AppRoutePath,
    search: parseSearch(target.search),
    ...(target.hash.length > 1 ? { hash: target.hash.slice(1) } : {}),
  };
}

/** The address as text without the language, the form kept to come back to it (`addressOfText` reads it). */
export function textOfAddress(address: AppAddress): string {
  const hash = typeof address.hash === 'string' && address.hash !== '' ? `#${address.hash}` : '';
  return `${screenPathOf(address)}${stringifySearch(addressSearch(address))}${hash}`;
}
