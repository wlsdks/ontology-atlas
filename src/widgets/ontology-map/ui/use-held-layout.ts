import { useCallback, useEffect, useEffectEvent, useState } from "react";
import { failureCodeOf } from "@/shared/lib/failures/failure-code";
import { OUTDATED_LAYOUT } from "@/shared/lib/open-vault/view-layout/view-layout-client";

export interface HeldLayout<Laid> {
  /** The last layout that settled; null until the first does. */
  laid: Laid | null;
  /** Why the newest layout gave no picture, until one settles or the reader asks again. */
  failure: { code: string; arrangeAgain: () => void } | null;
}

/**
 * Hold then swap for a view laid out elsewhere: the layout drawn stays until the next one settles,
 * a failed one leaves it there and offers to ask again, and an outdated one says nothing. `ask`
 * keeps its identity while the view would ask for the same picture; null asks for none yet.
 */
export function useHeldLayout<Laid>(ask: (() => Promise<Laid>) | null, onFailed?: () => void): HeldLayout<Laid> {
  const [laid, setLaid] = useState<Laid | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!ask) return;
    let isCurrent = true;
    ask().then(
      (next) => {
        if (!isCurrent) return;
        setLaid(next);
        setCode(null);
      },
      (error: unknown) => {
        const failed = failureCodeOf(error) ?? "layout-failed";
        if (isCurrent && failed !== OUTDATED_LAYOUT) setCode(failed);
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [ask, attempt]);
  const reportFailed = useEffectEvent(() => onFailed?.());
  useEffect(() => {
    if (code !== null) reportFailed();
  }, [code]);
  const arrangeAgain = useCallback(() => {
    setCode(null);
    setAttempt((previous) => previous + 1);
  }, []);
  return { laid, failure: code === null ? null : { code, arrangeAgain } };
}
