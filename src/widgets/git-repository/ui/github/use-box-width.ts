import { useLayoutEffect, useRef, useState, type RefObject } from "react";

/** The width of a box from its first paint on. While the box is folded away it keeps the last one, so nothing in it is laid out anew. */
export function useBoxWidth<Box extends HTMLElement>(): [RefObject<Box | null>, number] {
  const ref = useRef<Box | null>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return undefined;
    const read = () => {
      const now = box.getBoundingClientRect().width;
      if (now > 0) setWidth(now);
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}
