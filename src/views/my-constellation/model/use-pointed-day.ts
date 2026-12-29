import { useEffect, useMemo, useRef, useState } from 'react';

import { afterRest, holdFor, type CancelDelay } from '@/shared/lib/scheduling/delays';

/** As on the map: a pointer that only sweeps across the days shows none of them. */
const REST_BEFORE_SHOWN_MS = 80;
const STAYS_AFTER_MS = 1000;

/** The day whose words are shown, and the one Moru went to: he stays there a little after a person left it. Both are dates. */
export function usePointedDay() {
  const [shown, setShown] = useState<string | null>(null);
  const [visited, setVisited] = useState<string | null>(null);
  const cancel = useRef<CancelDelay>(() => {});
  useEffect(() => () => cancel.current(), []);
  const acts = useMemo(() => {
    const show = (date: string) => {
      cancel.current();
      setShown(date);
      setVisited(date);
    };
    return {
      show,
      point(date: string) {
        cancel.current();
        cancel.current = afterRest(() => show(date), REST_BEFORE_SHOWN_MS);
      },
      leave() {
        cancel.current();
        setShown(null);
        cancel.current = holdFor(() => setVisited(null), STAYS_AFTER_MS);
      },
    };
  }, []);
  return { shown, visited, ...acts };
}
