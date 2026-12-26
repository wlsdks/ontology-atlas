import { useLayoutEffect, useState, type RefObject } from 'react';

/** Whether a clamped text shows whole, measured again whenever its box or its letters change size. */
export function useFits(ref: RefObject<HTMLElement | null>, text: string | null): boolean {
  const [fits, setFits] = useState(true);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setFits(element.scrollHeight <= element.clientHeight + 1);
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(element);
    return () => watcher.disconnect();
  }, [ref, text]);
  return fits;
}
