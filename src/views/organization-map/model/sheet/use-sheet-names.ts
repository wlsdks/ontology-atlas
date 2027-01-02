import { useEffect, useMemo, useState } from 'react';

import type { NameWeight, OrganizationMapDocument, SheetNames, UnitSigns } from '@/widgets/organization-map';

const WEIGHT_TOKEN: Record<NameWeight, string> = { department: '--font-weight-emphasis', team: '--font-weight-normal' };
const WEIGHT_FALLBACK: Record<NameWeight, string> = { department: '560', team: '400' };
/** Widths are measured once at this size and scaled: a face's advances grow with its size. */
const MEASURED_AT_PX = 100;

/** Every unit's name in the page's own letters, measured again once its fonts have loaded. */
export function useSheetNames(documents: ReadonlyMap<string, OrganizationMapDocument>, signs: ReadonlyMap<string, UnitSigns>): SheetNames {
  const [areFontsReady, setAreFontsReady] = useState(() => document.fonts === undefined || document.fonts.status === 'loaded');
  useEffect(() => {
    if (areFontsReady) return undefined;
    let isLive = true;
    void document.fonts.ready.then(() => {
      if (isLive) setAreFontsReady(true);
    });
    return () => {
      isLive = false;
    };
  }, [areFontsReady]);
  const measure = useMemo(() => measureOf(areFontsReady), [areFontsReady]);
  return useMemo(
    () => ({
      widthOf: (slug, weight, sizePx) => (measure(documents.get(slug)?.title ?? slug, weight) * sizePx) / MEASURED_AT_PX,
      signsOf: (slug) => Number(signs.get(slug)?.differs ?? false) + Number(signs.get(slug)?.pastDue ?? false),
    }),
    [documents, measure, signs],
  );
}

/** `areFontsReady` only tells the widths of two faces apart. */
function measureOf(areFontsReady: boolean): (text: string, weight: NameWeight) => number {
  const context = document.createElement('canvas').getContext('2d');
  const root = getComputedStyle(document.documentElement);
  const family = getComputedStyle(document.body).fontFamily || 'sans-serif';
  const known = new Map<string, number>();
  return (text, weight) => {
    const key = `${areFontsReady} ${weight} ${text}`;
    const held = known.get(key);
    if (held !== undefined) return held;
    let width = text.length * MEASURED_AT_PX;
    if (context) {
      context.font = `${root.getPropertyValue(WEIGHT_TOKEN[weight]).trim() || WEIGHT_FALLBACK[weight]} ${MEASURED_AT_PX}px ${family}`;
      width = context.measureText(text).width;
    }
    known.set(key, width);
    return width;
  };
}
