import { useLayoutEffect, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';

import { fitBar, type BarForm } from './bar-fit';

interface Asked {
  /** The bar's parts have places of their own, so nothing is measured. */
  isOff: boolean;
  hasTabs: boolean;
  hasMeta: boolean;
  /** Something stands at the bar's end. */
  hasEnd: boolean;
  /** The fact stays on the row; what may leave after the folder's name is the fact or the presses, whole. */
  keepsRow: boolean;
  hasFoldedActions: boolean;
  onMetaAway?: (isAway: boolean) => void;
}

/** What React draws of the form; the rest is written on the row itself, so what gives way next measures the room it left. */
interface Placed {
  areTabsBelow: boolean;
  isMetaBelow: boolean;
  metaHeight: number;
}

const ON_ROW: Placed = { areTabsBelow: false, isMetaBelow: false, metaHeight: 0 };
/** The fact's `ml-1`, which stands before it on the row only. */
const META_MARGIN_PX = 4;

const px = (length: string) => Number.parseFloat(length) || 0;
const givingWay = (box: Element) => [...box.querySelectorAll<HTMLElement>('[data-gives-way]')];

/** The width that a cut text or a strip that scrolls inside `box` would take besides what it has. */
function hiddenIn(box: Element): number {
  const strips = [...box.querySelectorAll<HTMLElement>('[data-scroll-x]')];
  return [...givingWay(box), ...strips].reduce((sum, part) => sum + Math.max(0, part.scrollWidth - part.clientWidth), 0);
}

/** How much shorter such a text may still get: `data-gives-way` says how many pixels of it stay. */
const leftToCut = (box: Element) => givingWay(box).reduce((sum, part) => sum + part.clientWidth - Math.min(px(part.dataset.givesWay ?? ''), part.scrollWidth), 0);

/**
 * The fact's natural width: the span of its own children, so the full-width line it stands on under
 * the bar, or a popover it holds (hidden, or open past its box), does not count.
 */
function metaWidth(meta: HTMLElement): number {
  let left = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  const range = document.createRange();
  for (const node of meta.childNodes) {
    let box: DOMRect | null = null;
    if (node instanceof Element) box = node.getBoundingClientRect();
    else if (node instanceof Text && node.data.trim() && typeof range.getBoundingClientRect === 'function') {
      range.selectNodeContents(node);
      box = range.getBoundingClientRect();
    }
    if (!box || box.width === 0) continue;
    left = Math.min(left, box.left);
    right = Math.max(right, box.right);
  }
  return right > left ? right - left : 0;
}

function toggle(row: HTMLElement, name: string, isOn: boolean) {
  if (isOn) row.setAttribute(name, '');
  else row.removeAttribute(name);
}

const wholeAttribute = ({ keepsRow, onMetaAway }: Asked) => (!keepsRow ? null : onMetaAway ? 'data-fact-away' : 'data-actions-folded');

function write(row: HTMLElement, { level, isLastAway }: BarForm, asked: Asked) {
  toggle(row, 'data-actions-icons', level > 0);
  toggle(row, 'data-folder-name-away', level > 1);
  const whole = wholeAttribute(asked);
  if (whole) toggle(row, whole, isLastAway);
}

/** Whether the row would hold its children in `form`; where they stand now does not change the sum. */
function isRoomy(row: HTMLElement, form: BarForm, texts: 'whole' | 'cut', asked: Asked): boolean {
  write(row, form, asked);
  const crumbs = row.querySelector<HTMLElement>('[data-page-header-crumbs]');
  if (!crumbs) return true;
  const meta = crumbs.querySelector<HTMLElement>('[data-page-header-meta]');
  const tabs = row.querySelector<HTMLElement>('[data-page-tabs-body]');
  const end = row.querySelector<HTMLElement>(':scope > [data-page-header-end]');
  const style = getComputedStyle(row);
  const gap = px(style.columnGap);
  const lead = px(getComputedStyle(crumbs).columnGap) + META_MARGIN_PX;
  const isMetaDrawn = meta !== null && meta.getClientRects().length > 0;
  const crumbsBox = crumbs.getBoundingClientRect();
  let wanted = isMetaDrawn && meta.dataset.pageHeaderMetaPlace === 'row' ? meta.getBoundingClientRect().left - lead - crumbsBox.left : crumbsBox.width;
  const parts: HTMLElement[] = [];
  if (isMetaDrawn && (asked.keepsRow || !form.isLastAway)) {
    wanted += lead + metaWidth(meta);
    parts.push(meta);
  }
  if (tabs && form.tabs === 'bar') {
    wanted += gap + tabs.getBoundingClientRect().width;
    parts.push(tabs);
  }
  if (end) {
    wanted += gap + Math.max(end.getBoundingClientRect().width, end.scrollWidth);
    parts.push(end);
  }
  for (const part of parts) {
    // On a page that keeps its row a press's words may be cut too; elsewhere they stand whole beside a cut fact.
    if (texts === 'cut' && (asked.keepsRow || part === meta)) wanted -= leftToCut(part);
    else wanted += hiddenIn(part);
  }
  return wanted + px(style.paddingLeft) + px(style.paddingRight) <= row.clientWidth + 0.5;
}

/** Writes the form that fits on the row and answers where React draws the rest; `null` before the row is laid out. */
function settle(row: HTMLElement | null, asked: Asked): Placed | null {
  if (!row || row.clientWidth === 0) return null;
  const form = fitBar({
    hasTabs: asked.hasTabs,
    hasLast: asked.keepsRow ? Boolean(asked.onMetaAway) || asked.hasFoldedActions : asked.hasMeta,
    isRoomy: (each, texts) => isRoomy(row, each, texts, asked),
  });
  if (asked.keepsRow) asked.onMetaAway?.(form.isLastAway);
  const meta = row.querySelector('[data-page-header-meta]');
  const isMetaBelow = asked.hasMeta && !asked.keepsRow && form.isLastAway;
  return { areTabsBelow: form.tabs === 'below', isMetaBelow, metaHeight: isMetaBelow && meta ? meta.getBoundingClientRect().height : 0 };
}

const isSame = (a: Placed, b: Placed) => a.areTabsBelow === b.areTabsBelow && a.isMetaBelow === b.isMetaBelow && Math.abs(a.metaHeight - b.metaHeight) < 0.5;

/**
 * What of the bar gives way (`bar-fit.ts`): measured before paint, after every render (a count or an
 * action may arrive), and whenever the row or a part of it changes size, rendered at once from the
 * observer too, so no frame shows the row overflowing. Without layout (a test's document) it stands whole.
 */
export function useBarFit(row: RefObject<HTMLElement | null>, { isOff, hasTabs, hasMeta, hasEnd, keepsRow, hasFoldedActions, onMetaAway }: Asked): Placed {
  const [placed, setPlaced] = useState(ON_ROW);
  const isMeasured = !isOff && typeof ResizeObserver !== 'undefined';
  // After every render, settling at once: the answer does not depend on the form the bar stands in.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (!isMeasured) return;
    const next = settle(row.current, { isOff, hasTabs, hasMeta, hasEnd, keepsRow, hasFoldedActions, onMetaAway });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- only the laid out row says what fits on it
    if (next) setPlaced((current) => (isSame(current, next) ? current : next));
  });
  useLayoutEffect(() => {
    const element = row.current;
    if (!isMeasured || !element) return undefined;
    const observer = new ResizeObserver(() => flushSync(() => {
      const next = settle(element, { isOff, hasTabs, hasMeta, hasEnd, keepsRow, hasFoldedActions, onMetaAway });
      if (next) setPlaced((current) => (isSame(current, next) ? current : next));
    }));
    observer.observe(element);
    for (const part of [...element.children, ...element.querySelectorAll('[data-page-header-meta], [data-page-tabs-body]')]) observer.observe(part);
    return () => {
      observer.disconnect();
      for (const name of ['data-actions-icons', 'data-folder-name-away', 'data-fact-away', 'data-actions-folded']) element.removeAttribute(name);
      if (keepsRow) onMetaAway?.(false);
    };
  }, [row, isMeasured, isOff, hasTabs, hasMeta, hasEnd, keepsRow, hasFoldedActions, onMetaAway]);
  return isMeasured ? placed : ON_ROW;
}
