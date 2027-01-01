import { useDeferredValue, useLayoutEffect, useMemo, useState, type RefObject } from 'react';

import type { TicketsOverTime } from '@/shared/lib/tickets/use-tickets-over-time';

import { laidPages, type LaidPage } from '../../../model/relations/picture/laid-pages';
import type { PictureLayout } from '../../../model/relations/picture/layout';
import { createPictureLayouts } from '../../../model/relations/picture/layouts-of-pages';
import type { Measure } from '../../../model/relations/picture/paper';

const STUB_PX = 42;
const STUB_OF_FIVE_DIGITS_PX = 54;
const FOUR_DIGITS = 'T-9999'.length;

export interface BoxPx {
  width: number;
  height: number;
}

/** The inner size of `ref`, without what a scrollbar takes; `null` until it has one. */
export function useBox(ref: RefObject<HTMLElement | null>): BoxPx | null {
  const [box, setBox] = useState<BoxPx | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const read = () => {
      const { clientWidth: width, clientHeight: height } = element;
      if (width > 0) setBox((before) => (before?.width === width && before.height === height ? before : { width, height }));
    };
    read();
    const size = new ResizeObserver(read);
    size.observe(element);
    return () => size.disconnect();
  }, [ref]);
  return box;
}

const startOfDay = (atMs: number) => new Date(atMs).setHours(0, 0, 0, 0);

interface PictureAsked {
  over: TicketsOverTime;
  /** What the picture shows begins here; another one is another picture. */
  untilAt: string | null;
  box: BoxPx | null;
  scale: number;
  hasStrip: boolean;
  measure: Measure;
}

export interface Picture {
  layout: PictureLayout;
  pages: readonly LaidPage[];
}

/** The picture of what was told, which is made when tickets, lines or the width come, and never for a press, a hover or a scroll. */
export function usePicture({ over: { pages: told }, untilAt, box, scale, hasStrip, measure }: PictureAsked): Picture | null {
  const [visitMs] = useState(() => Date.now());
  const [laid, setLaid] = useState<{ untilAt: string | null; pages: readonly LaidPage[] }>({ untilAt, pages: [] });
  const pages = laidPages(laid.untilAt === untilAt ? laid.pages : [], told, visitMs);
  if (laid.untilAt !== untilAt || laid.pages !== pages) setLaid({ untilAt, pages });
  const [layOut] = useState(createPictureLayouts);
  // A window that is being resized shows the last picture until the next one is made.
  const size = useDeferredValue(box);
  const hasLongNumbers = pages.some(({ tickets }) => tickets.some(({ number }) => number.length > FOUR_DIGITS));
  const layout = useMemo(
    () => (size === null || pages.length === 0 ? null : layOut(pages, { widthPx: size.width / scale, heightPx: size.height / scale, hasStrip, stubPx: hasLongNumbers ? STUB_OF_FIVE_DIGITS_PX : STUB_PX, measure, dayOf: startOfDay })),
    [layOut, pages, size, scale, hasStrip, hasLongNumbers, measure],
  );
  return useMemo(() => (layout ? { layout, pages } : null), [layout, pages]);
}
