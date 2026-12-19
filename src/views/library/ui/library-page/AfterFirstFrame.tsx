import { startTransition, useEffect, useState, type ReactNode } from "react";
import { nextFrame } from "@/shared/lib/scheduling/frame-loop";

/**
 * Mounts `children` one frame after this box is drawn, holding their flex room meanwhile. While the
 * folder is still being read every arriving part would restart a transition and hold the first rows
 * back, so the mount is a plain update instead.
 */
export function AfterFirstFrame({ children, reading }: { children: ReactNode; reading: boolean }) {
  const [ready, setReady] = useState(false);
  const [readingAtMount] = useState(reading);
  useEffect(() => {
    return nextFrame(() => {
      if (readingAtMount) setReady(true);
      else startTransition(() => setReady(true));
    });
  }, [readingAtMount]);
  return ready ? children : <div aria-hidden className="flex min-h-0 min-w-0 flex-1" />;
}
