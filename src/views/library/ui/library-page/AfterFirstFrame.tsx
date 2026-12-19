import { startTransition, useEffect, useState, type ReactNode } from "react";
import { yieldToFrame } from "@/shared/lib/scheduling/yield-to-frame";

/**
 * Mounts `children` once the browser has had a turn after this box is drawn, holding their flex room meanwhile. While the
 * folder is still being read every arriving part would restart a transition and hold the first rows
 * back, so the mount is a plain update instead.
 */
export function AfterFirstFrame({ children, reading }: { children: ReactNode; reading: boolean }) {
  const [ready, setReady] = useState(false);
  const [readingAtMount] = useState(reading);
  useEffect(() => {
    let live = true;
    void yieldToFrame().then(() => {
      if (!live) return;
      if (readingAtMount) setReady(true);
      else startTransition(() => setReady(true));
    });
    return () => {
      live = false;
    };
  }, [readingAtMount]);
  return ready ? children : <div aria-hidden className="flex min-h-0 min-w-0 flex-1" />;
}
