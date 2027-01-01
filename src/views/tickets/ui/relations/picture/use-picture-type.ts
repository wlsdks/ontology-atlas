import { useEffect, useMemo, useState, type CSSProperties } from 'react';

import type { Measure } from '../../../model/relations/picture/paper';

/** The picture is laid out at the page's first text size, and grows as a whole with a larger one. */
const ROOT_PX = 16;
const TYPE = { '--text-body': '13px', '--text-body--line-height': '20px', '--leading-body': '20px', '--text-label': '11.5px', '--text-label--line-height': '16px' } as const;
const BODY_PX = 13;
/** What is measured is the type of a title; a label is so much smaller. */
export const LABEL_OF_BODY = 11.5 / BODY_PX;
const WIDE_LETTER_PX = 7;

export interface PictureType {
  measure: Measure;
  /** How much larger than it was laid out the picture is shown. */
  scale: number;
  style: CSSProperties;
}

const scaleNow = () => (typeof document === 'undefined' ? 1 : (parseFloat(getComputedStyle(document.documentElement).fontSize) || ROOT_PX) / ROOT_PX);

/** The width of words in the page's own type, once its fonts are there, and the size of text the person chose. */
export function usePictureType(): PictureType {
  const [hasFonts, setHasFonts] = useState(() => document.fonts?.status !== 'loading');
  const [scale, setScale] = useState(scaleNow);
  useEffect(() => {
    if (hasFonts) return undefined;
    let isShown = true;
    void document.fonts.ready.then(() => {
      if (isShown) setHasFonts(true);
    });
    return () => {
      isShown = false;
    };
  }, [hasFonts]);
  useEffect(() => {
    const chosen = new MutationObserver(() => setScale(scaleNow()));
    chosen.observe(document.documentElement, { attributes: true, attributeFilter: ['data-text-size'] });
    return () => chosen.disconnect();
  }, []);
  const measure = useMemo(() => measureIn(hasFonts ? 'page' : 'fallback'), [hasFonts]);
  return useMemo(() => ({ measure, scale, style: { ...TYPE, zoom: scale } as CSSProperties }), [measure, scale]);
}

/** Each text is measured once for a face; widths read before the page's own face came are read again. */
function measureIn(_face: 'page' | 'fallback'): Measure {
  const context = document.createElement('canvas').getContext('2d');
  if (context) context.font = `${BODY_PX}px ${getComputedStyle(document.body).fontFamily || 'sans-serif'}`;
  const known = new Map<string, number>();
  return (text) => {
    const held = known.get(text);
    if (held !== undefined) return held;
    const px = context ? context.measureText(text).width : text.length * WIDE_LETTER_PX;
    known.set(text, px);
    return px;
  };
}
