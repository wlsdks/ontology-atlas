import { useLayoutEffect, useState, type RefObject } from "react";

/**
 * Which of `forms`, the whole one first, `boxRef` has room for. Begins again when `fits` changes: it names
 * the text, the room and whatever stands beside.
 */
export function useShorterUntilFits(boxRef: RefObject<HTMLElement | null>, forms: number, fits: string): number {
  const [fitted, setFitted] = useState({ fits, cut: 0 });
  if (fitted.fits !== fits) setFitted({ fits, cut: 0 });
  const isShortest = fitted.cut >= forms - 1;

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box || isShortest || box.scrollWidth <= box.clientWidth) return;
    // What fits is known only once it is laid out; the answer is drawn before anything is painted.
    setFitted({ fits, cut: fitted.cut + 1 });
  }, [boxRef, fits, fitted.cut, isShortest]);

  return Math.min(fitted.cut, forms - 1);
}
