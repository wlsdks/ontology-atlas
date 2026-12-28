import { useEffect, useMemo, useRef, useState } from "react";

import { afterRest, type CancelDelay } from "@/shared/lib/scheduling/delays";

/** A pointer that rests this long aims at nothing. */
const AT_REST_MS = 1_500;

/** Keeps `latest` as it was while the pointer moves over the element that has `aim`, so no row leaves from under it. `canHold` says whether the kept one may still stand for the latest. */
export function useHeldWhileAimed<T>(latest: T, canHold: (kept: T, latest: T) => boolean) {
  const [isAiming, setAiming] = useState(false);
  const [kept, setKept] = useState(latest);
  const rest = useRef<CancelDelay | null>(null);
  useEffect(() => () => rest.current?.(), []);
  const aim = useMemo(() => {
    const end = () => {
      rest.current?.();
      setAiming(false);
    };
    return {
      onPointerMove: () => {
        rest.current?.();
        setAiming(true);
        rest.current = afterRest(() => setAiming(false), AT_REST_MS);
      },
      onPointerLeave: end,
    };
  }, []);
  const isHeld = isAiming && canHold(kept, latest);
  if (!isHeld && kept !== latest) setKept(latest);
  return [isHeld ? kept : latest, aim] as const;
}
