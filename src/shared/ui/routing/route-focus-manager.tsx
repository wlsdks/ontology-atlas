import { useRouter, type AnyRouter } from '@tanstack/react-router';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { withSearch, type AppAddress } from '@/shared/lib/navigation/app-address';
import { stripLocalePrefix } from '@/shared/lib/navigation/nav-destination';
import { useCommittedAddress, useCommittedSearchText } from '@/shared/lib/navigation/use-committed-address';
import { readStoredJson, removeStoredText, writeStoredJson } from '@/shared/lib/preferences/preference-storage/browser-storage';
import { afterRest, deadline, type CancelDelay } from '@/shared/lib/scheduling/delays';

const ROUTE_FOCUS_INTENT_KEY = 'ontology-atlas:route-focus-intent';
const ROUTE_FOCUS_INTENT_MAX_AGE_MS = 10_000;
const ROUTE_FOCUS_QUERY_KEY = 'focus';
const ROUTE_FOCUS_QUERY_VALUE = 'main';
/** How long the arrived screen's DOM stays unchanged before its heading is taken as the one to focus. */
const DOM_REST_MS = 120;
/** The latest an arrival waits for a quiet DOM before it focuses what is there. */
const ARRIVAL_FOCUS_DEADLINE_MS = 2_000;

interface RouteFocusIntent {
  surfacePath: string;
  createdAt: number;
}

function normalizeRouteSurfacePath(pathname: string): string {
  const withoutLocale = stripLocalePrefix(pathname);
  if (withoutLocale === '/') return withoutLocale;
  return withoutLocale.replace(/\/+$/, '');
}

/** The address with the marker that hands focus to the destination's main landmark on arrival. */
export function withRouteFocus(address: AppAddress): AppAddress {
  return withSearch(address, { [ROUTE_FOCUS_QUERY_KEY]: ROUTE_FOCUS_QUERY_VALUE });
}

/** Whether the address came from a door that opens the screen as a whole, such as the menu, and names nothing on it. */
export function hasRouteFocus(search: object): boolean {
  return (search as Record<string, unknown>)[ROUTE_FOCUS_QUERY_KEY] === ROUTE_FOCUS_QUERY_VALUE;
}

/** The search after a press on the screen itself, which the door's marker no longer speaks for. */
export function withoutRouteFocus<Search extends object>(search: Search): Search {
  const { [ROUTE_FOCUS_QUERY_KEY]: _marker, ...rest } = search as Record<string, unknown>;
  return rest as Search;
}

/** The address already names an entry that the screen on show does not stand for yet. */
const isOnItsWay = ({ latestLocation, state: { resolvedLocation } }: AnyRouter) =>
  resolvedLocation !== undefined && resolvedLocation.state.__TSR_key !== latestLocation.state.__TSR_key;

/**
 * `pathname` is the screen on show: once the address names another, a write here would call that move back.
 * A second press of the same door has a marker of its own, which goes once the screen has read it: without
 * it the press would say that nothing was open there.
 */
function clearRouteFocusQueryMarker(router: AnyRouter, pathname: string) {
  if (normalizeRouteSurfacePath(router.latestLocation.pathname) !== normalizeRouteSurfacePath(pathname)) return;
  if (router.latestLocation.search[ROUTE_FOCUS_QUERY_KEY] !== ROUTE_FOCUS_QUERY_VALUE) return;
  if (isOnItsWay(router)) {
    const stopWaiting = router.subscribe('onResolved', () => {
      stopWaiting();
      clearRouteFocusQueryMarker(router, pathname);
    });
    return;
  }
  void router.navigate({
    to: './',
    params: (current) => current,
    search: withoutRouteFocus,
    hash: true,
    replace: true,
    resetScroll: false,
    hashScrollIntoView: false,
  });
}

/**
 * Persists the reading-start intent across a locale-layout or WebView remount; call right
 * before client navigation.
 */
export function rememberRouteFocusIntent(pathname: string) {
  const intent: RouteFocusIntent = {
    surfacePath: normalizeRouteSurfacePath(pathname),
    createdAt: Date.now(),
  };
  writeStoredJson(ROUTE_FOCUS_INTENT_KEY, intent, 'session');
}

function consumeRouteFocusIntent(surfacePath: string): boolean {
  const stored = readStoredJson(ROUTE_FOCUS_INTENT_KEY, 'session');
  if (stored === undefined) return false;
  const intent: Partial<RouteFocusIntent> =
    stored !== null && typeof stored === "object" ? stored : {};
  const age = Date.now() - Number(intent.createdAt);
  if (!Number.isFinite(age) || age < 0 || age > ROUTE_FOCUS_INTENT_MAX_AGE_MS) {
    removeStoredText(ROUTE_FOCUS_INTENT_KEY, 'session');
    return false;
  }
  if (intent.surfacePath !== surfacePath) return false;
  removeStoredText(ROUTE_FOCUS_INTENT_KEY, 'session');
  return true;
}

/**
 * After client navigation, hands focus that is outside the destination to its heading or main
 * landmark, unless the destination already focused something in main or a modal.
 */
export function RouteFocusManager() {
  const { pathname } = useCommittedAddress();
  const surfacePath = normalizeRouteSurfacePath(pathname);
  const previousSurfaceRef = useRef<string | null>(null);
  // Read from the screen on show: a destination may replace the query in its own mount effect.
  const hasUrlFocusIntent = useCommittedSearchText(ROUTE_FOCUS_QUERY_KEY) === ROUTE_FOCUS_QUERY_VALUE;
  /*
   * The arrival re-runs when a marker appears, never when one goes: a destination clears the marker
   * once it has taken focus, and re-running then would cancel the arrival in progress.
   */
  const [urlIntent, setUrlIntent] = useState({ present: hasUrlFocusIntent, appearances: 0 });
  if (urlIntent.present !== hasUrlFocusIntent) {
    setUrlIntent({
      present: hasUrlFocusIntent,
      appearances: urlIntent.appearances + (hasUrlFocusIntent ? 1 : 0),
    });
  }
  const readUrlFocusIntent = useEffectEvent(() => hasUrlFocusIntent);
  const router = useRouter();
  const clearUrlFocusIntent = useEffectEvent(() => clearRouteFocusQueryMarker(router, pathname));

  useEffect(() => {
    const previousSurface = previousSurfaceRef.current;
    previousSurfaceRef.current = surfacePath;
    const hasExplicitIntent =
      consumeRouteFocusIntent(surfacePath) || readUrlFocusIntent();
    if (
      (previousSurface === null || previousSurface === surfacePath) &&
      !hasExplicitIntent
    ) {
      return;
    }

    /*
     * Focus that moves after the person pressed a key or the pointer since arrival was placed by
     * them, wherever it sits: a page-header control lies outside `#main` and must not be taken
     * back later. A move with no input before it is the page's own and still yields to arrival.
     */
    let personActedSinceArrival = false;
    let focusMovedSinceArrival = false;
    const notePersonInput = () => {
      personActedSinceArrival = true;
    };
    const noteFocusMove = () => {
      if (personActedSinceArrival) focusMovedSinceArrival = true;
    };

    // What is being written in is the person's, even where the page put the focus there or no key said so (dictation, a paste).
    const noteWriting = () => {
      focusMovedSinceArrival = true;
    };

    const focusDestination = (): boolean => {
      const main = document.querySelector<HTMLElement>('#main');
      // The loading placeholder's `#main` is not the destination: focus would drop to body when
      // the real screen replaces it.
      if (!main || main.dataset.routeLoading === 'true') return false;

      const active = document.activeElement;
      if (
        active instanceof HTMLElement &&
        active !== document.body &&
        active !== document.documentElement &&
        (focusMovedSinceArrival ||
          main.contains(active) ||
          active.closest('[aria-modal="true"]'))
      ) {
        clearUrlFocusIntent();
        return true;
      }

      /*
       * A heading that is itself a control (an in-place editor) is not the title to announce, and
       * setting its `tabIndex` to -1 below would drop it from the tab order; the landmark is the
       * target, as `?focus=main` promises.
       */
      const heading = document.querySelector<HTMLElement>(
        'h1:not([hidden]):not([aria-hidden="true"])',
      );
      const headingIsControl =
        heading !== null &&
        (heading.tabIndex >= 0 ||
          heading.getAttribute('role') === 'button' ||
          heading.getAttribute('role') === 'link');
      const target = heading && !headingIsControl ? heading : main;
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
      clearUrlFocusIntent();
      return true;
    };

    let settle: CancelDelay | null = null;
    let giveUp: CancelDelay | null = null;
    const observer = new MutationObserver(() => scheduleFocus());
    const stop = () => {
      observer.disconnect();
      document.removeEventListener('focusin', noteFocusMove, true);
      document.removeEventListener('keydown', notePersonInput, true);
      document.removeEventListener('pointerdown', notePersonInput, true);
      document.removeEventListener('input', noteWriting, true);
      settle?.();
      giveUp?.();
    };
    const scheduleFocus = () => {
      if (!document.querySelector('#main:not([data-route-loading])')) return;
      settle?.();
      // The static-export destination can swap its surface right after first paint, so focus
      // waits until the DOM has stopped changing long enough to own a stable h1.
      settle = afterRest(() => {
        if (focusDestination()) stop();
      }, DOM_REST_MS);
    };

    observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener('keydown', notePersonInput, true);
    document.addEventListener('pointerdown', notePersonInput, true);
    document.addEventListener('focusin', noteFocusMove, true);
    document.addEventListener('input', noteWriting, true);
    scheduleFocus();
    giveUp = deadline(() => {
      focusDestination();
      stop();
    }, ARRIVAL_FOCUS_DEADLINE_MS);
    return stop;
  }, [surfacePath, urlIntent.appearances]);

  return null;
}
