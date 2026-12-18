import { useEffect, useLayoutEffect, useState } from "react";

import type { SourcePick } from "../model/source-pick";

/**
 * Escape clears a pick, and so does a picked folder that left the disk. Returns the name of the
 * folder that left, said once: the next pick clears it.
 */
export function usePickClearing({
  pick,
  onPick,
  isGone,
}: {
  pick: SourcePick | null;
  onPick: (pick: SourcePick | null) => void;
  /** No folder the pick names holds a source, judged only once the folder is read whole. */
  isGone: boolean;
}): string | null {
  useEffect(() => {
    if (pick === null) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) onPick(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onPick, pick]);
  const vanishedPick = isGone ? pick : null;
  const [gone, setGone] = useState<string | null>(null);
  if (vanishedPick && gone !== vanishedPick.name) setGone(vanishedPick.name);
  if (gone !== null && pick !== null && !vanishedPick) setGone(null);
  // Before the paint, so no frame says the folder left while its chip still stands.
  useLayoutEffect(() => {
    if (vanishedPick) onPick(null);
  }, [onPick, vanishedPick]);
  return gone;
}
