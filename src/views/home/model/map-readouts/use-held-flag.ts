import { useEffect, useState } from "react";
import { afterDelay } from "@/shared/lib/scheduling/sleep";

/**
 * A flag that turns on at once and off only after it has stayed off for `holdMs`, so a drop of a
 * few frames (the map's arcs between two arrival passes) does not reflow what it shows. `release`
 * turns it off at once, for a change the person asked for.
 */
export function useHeldFlag(value: boolean, holdMs: number, release = false): boolean {
  const [held, setHeld] = useState(value);
  if (value && !held) setHeld(true);
  if (!value && held && release) setHeld(false);
  useEffect(() => {
    if (value || !held) return undefined;
    const timer = afterDelay(() => setHeld(false), holdMs);
    return () => timer();
  }, [value, held, holdMs]);
  return value || held;
}
