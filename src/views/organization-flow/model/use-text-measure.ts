import { useEffect, useMemo, useState } from 'react';

import type { FlowFont, MeasureText } from './flow-geometry';

/** The weights and sizes the drawing sets its words in: a step's title, and every smaller word. */
const FONT_OF: Record<FlowFont, { weight: string; size: string }> = {
  title: { weight: '--font-weight-emphasis', size: '--text-body' },
  label: { weight: '--font-weight-signature', size: '--text-label' },
};

/**
 * Measures words in the type the drawing sets them in, read from the page's own tokens, once the
 * page's fonts have loaded (before that a width is the fallback face's). Each text is measured
 * once per font.
 */
export function useTextMeasure(): MeasureText {
  const [fontsReady, setFontsReady] = useState(() => typeof document === 'undefined' || !document.fonts || document.fonts.status === 'loaded');
  useEffect(() => {
    if (fontsReady || typeof document === 'undefined' || !document.fonts) return undefined;
    let live = true;
    void document.fonts.ready.then(() => {
      if (live) setFontsReady(true);
    });
    return () => {
      live = false;
    };
  }, [fontsReady]);
  // Widths read before the page's own face loaded are read again after it.
  return useMemo(() => textMeasure(fontsReady ? 'page' : 'fallback'), [fontsReady]);
}

/** A measure over a canvas set in the page's own type; `face` only tells two faces' widths apart. */
function textMeasure(face: string): MeasureText {
  const style = typeof document === 'undefined' ? null : getComputedStyle(document.documentElement);
  const family = typeof document === 'undefined' ? 'sans-serif' : getComputedStyle(document.body).fontFamily || 'sans-serif';
  // A size token is in rem; the canvas takes pixels of the root's own size.
  const rem = parseFloat(style?.fontSize ?? '') || 16;
  const fonts = Object.fromEntries(
    (Object.keys(FONT_OF) as FlowFont[]).map((font) => {
      const weight = style?.getPropertyValue(FONT_OF[font].weight).trim() || '500';
      const size = (parseFloat(style?.getPropertyValue(FONT_OF[font].size) ?? '') || 0.75) * rem;
      return [font, `${weight} ${size}px ${family}`];
    }),
  ) as Record<FlowFont, string>;
  const context = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  const known = new Map<string, number>();
  return (text: string, font: FlowFont) => {
    const key = `${face}\u0000${font}\u0000${text}`;
    const held = known.get(key);
    if (held !== undefined) return held;
    let width = text.length * 7;
    if (context) {
      context.font = fonts[font];
      width = context.measureText(text).width;
    }
    known.set(key, width);
    return width;
  };
}
