import { useState } from "react";

/** Whether `value` is another than it was first drawn with, so that only a change moves and no arrival does. */
export function useHasChanged(value: unknown): boolean {
  const [first] = useState(value);
  const [hasChanged, setHasChanged] = useState(false);
  if (!hasChanged && first !== value) setHasChanged(true);
  return hasChanged;
}
