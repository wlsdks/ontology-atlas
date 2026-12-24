import { useEffect, useMemo } from "react";

import { ArrivalMotion } from "./arrival-motion";

/** What `folder`'s saves bring to the map. It lets go of all of it when another folder is opened, and when the map goes. */
export function useArrivalMotion(folder: string | null, requestFrame: () => void): ArrivalMotion {
  const motion = useMemo(() => new ArrivalMotion(requestFrame), [requestFrame]);
  useEffect(() => () => motion.forget(), [folder, motion]);
  return motion;
}
