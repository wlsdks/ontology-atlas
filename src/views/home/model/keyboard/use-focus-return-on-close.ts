import { useEffect, useRef } from "react";
import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import { strandedFocusStep } from "../../lib/keyboard/topology-focus-return";

/** When `open` turns false, a stranded focus goes to the first of `testIds` the close renders. */
export function useFocusReturnOnClose(open: boolean, testIds: readonly string[]): void {
  const intent = useFocusIntent();
  const wasOpen = useRef(open);
  const targets = useRef(testIds);
  useEffect(() => {
    targets.current = testIds;
  });
  useEffect(() => {
    const closed = wasOpen.current && !open;
    wasOpen.current = open;
    if (closed) intent.step(strandedFocusStep(targets.current));
  }, [intent, open]);
}
