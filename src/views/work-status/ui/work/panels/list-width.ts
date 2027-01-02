import { useEffect, useState } from 'react';

import { USUAL_CELL_WIDTH } from '@/features/terminal';
import { readStoredJson, writeStoredJson } from '@/shared/lib/preferences/preference-storage/browser-storage';
import { useRailWidth } from '@/shared/lib/preferences/rail-names';
import { rootFontPx } from '@/shared/ui/tokens/root-font-size';

import { LIST_REM, mostListWidth, type Room } from './panels';

/** In root letters, as what is kept is, so that larger letters make a wider list. */
const LEAST_REM = 15;
const KEY = 'work-list-width';
const readKept = (): number => {
  const kept = readStoredJson(KEY);
  return typeof kept === 'number' && Number.isFinite(kept) ? kept : LIST_REM;
};

export interface ListWidth {
  width: number;
  least: number;
  most: number;
  usual: number;
  /** `width` as the hand would have it, held to what the window has room for. */
  held: (width: number) => number;
  keep: (width: number) => void;
  /** Of the window and of the page beside the rail. */
  windowWidth: number;
  pageWidth: number;
}

/** How wide the person made the list. A narrower window shows less of it and forgets nothing. */
export function useListWidth(room: Room): ListWidth {
  const rail = useRailWidth();
  const [asked, setAsked] = useState(readKept);
  const [windowWidth, setWindowWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const resized = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', resized);
    return () => window.removeEventListener('resize', resized);
  }, []);
  const rem = rootFontPx();
  const [least, most] = [LEAST_REM * rem, mostListWidth(windowWidth, room, { cell: USUAL_CELL_WIDTH, rem, rail })];
  const held = (width: number) => Math.round(Math.max(least, Math.min(most, width)));
  const keep = (width: number) => {
    const next = held(width) / rem;
    setAsked(next);
    writeStoredJson(KEY, next);
  };
  return { width: held(asked * rem), least, most, usual: LIST_REM * rem, held, keep, windowWidth, pageWidth: windowWidth - rail };
}
