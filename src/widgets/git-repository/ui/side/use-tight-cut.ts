import { useLayoutEffect, useRef } from "react";

const ELLIPSIS = "…";

/** The width of `count` characters at the start of an element's words. */
function widthOf(element: HTMLElement, count: number): number {
  const range = document.createRange();
  range.setStart(element, 0);
  let left = count;
  const words = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = words.nextNode(); node; node = words.nextNode()) {
    const { length } = node.textContent ?? "";
    if (left <= length) {
      range.setEnd(node, left);
      return range.getBoundingClientRect().width;
    }
    left -= length;
  }
  return element.scrollWidth;
}

function ellipsisWidth(element: HTMLElement): number {
  const pen = document.createElement("canvas").getContext("2d");
  if (!pen) return 0;
  const { fontWeight, fontSize, fontFamily } = getComputedStyle(element);
  pen.font = `${fontWeight} ${fontSize} ${fontFamily}`;
  return pen.measureText(ELLIPSIS).width;
}

/** O(log n) measures of its n characters. */
function tighten(start: HTMLElement) {
  start.style.maxWidth = "";
  const room = start.clientWidth;
  if (start.scrollWidth <= room) return;
  const dots = ellipsisWidth(start);
  let [fits, over] = [0, start.textContent?.length ?? 0];
  while (over - fits > 1) {
    const middle = Math.floor((fits + over) / 2);
    if (widthOf(start, middle) + dots <= room) fits = middle;
    else over = middle;
  }
  if (fits > 0) start.style.maxWidth = `${Math.ceil((widthOf(start, fits) + dots) * 2) / 2}px`;
}

/**
 * For the start of a name whose end stands after it. CSS cuts at a whole character and leaves the rest of
 * the room empty, which reads as a space inside the name: the start is made as narrow as what it shows.
 * The ref goes on the start; its parent gives the room, and is itself only as wide as what stands in it,
 * so a line that grows is heard from the parent's own parent.
 */
export function useTightCut(name: string, className: string | undefined) {
  const ref = useRef<HTMLSpanElement | null>(null);
  useLayoutEffect(() => {
    const start = ref.current;
    const room = start?.parentElement;
    if (!start || !room || typeof ResizeObserver === "undefined") return undefined;
    tighten(start);
    const observer = new ResizeObserver(() => tighten(start));
    observer.observe(room);
    if (room.parentElement) observer.observe(room.parentElement);
    return () => observer.disconnect();
  }, [name, className]);
  return ref;
}
