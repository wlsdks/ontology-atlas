import { useCallback, useState } from 'react';

import { useLensOnFlat } from '../map-canvas/use-lens-on-flat';
import type { HomeRouteState } from '../route-state/url-state';
import type { HomeRouteStateUpdateOptions } from '../route-state/use-home-route-state';
import type { OutsideLensOnPage } from './use-outside-lens';

const NOTHING_CHOSEN = () => false;

export interface OutsideLensDoor {
  isOpen: boolean;
  /** Whether the View menu offers the lens: the app with a folder open. */
  isOffered: boolean;
  toggle: () => void;
  close: () => void;
  /** Whether the lens has been open on this page, from when its code stays on it. */
  isBrought: boolean;
  onPage: OutsideLensOnPage;
  hearPage: (onPage: OutsideLensOnPage | null) => void;
}

/** What the map knows of `?lens=outside` before the lens's code is here: whether it is open, and the way in and out. */
export function useOutsideLensDoor({ routeLens, vaultRoot, setRouteState }: {
  routeLens: HomeRouteState['lens'];
  /** The open folder's path in the app; null on the website and before a folder opens. */
  vaultRoot: string | null;
  setRouteState: (updater: Partial<HomeRouteState>, options?: HomeRouteStateUpdateOptions) => void;
}): OutsideLensDoor {
  const isOpen = routeLens === 'outside' && vaultRoot !== null;
  const [isBrought, setBrought] = useState(isOpen);
  if (isOpen && !isBrought) setBrought(true);
  const [heard, hearPage] = useState<OutsideLensOnPage | null>(null);
  const close = useCallback(() => setRouteState({ lens: null }), [setRouteState]);
  const showFlat = useLensOnFlat(isOpen, close);
  const toggle = useCallback(() => {
    if (isOpen) return close();
    showFlat();
    setRouteState({ lens: 'outside' });
  }, [close, isOpen, setRouteState, showFlat]);
  return {
    isOpen, isOffered: vaultRoot !== null, toggle, close, isBrought, hearPage,
    onPage: { onMap: isOpen ? (heard?.onMap ?? null) : null, selectConcept: isOpen && heard ? heard.selectConcept : NOTHING_CHOSEN },
  };
}
