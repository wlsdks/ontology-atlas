import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';

import type { Announce, RowKey } from './ModelRow';
import { afterDelay, type CancelDelay } from '@/shared/lib/scheduling/sleep';

/**
 * Which row is open (one at a time) and how it closes: every way a row closes goes through
 * `collapse`, so none of them drops the reader's place on `<body>`. The opener is found by the
 * row's key, not its test id: a row's opener changes from Add to Replace the moment a key is saved.
 */
export function useOpenRow() {
  const [expanded, setExpanded] = useState<RowKey | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const focusIntent = useFocusIntent();
  const collapse = useCallback((key: RowKey) => {
    setExpanded((current) => (current === key ? null : current));
    focusIntent.focus(
      () => rootRef.current?.querySelector<HTMLButtonElement>(`[data-row-opener="${key}"]`),
      { preventScroll: true },
    );
  }, [focusIntent]);

  return { expanded, setExpanded, rootRef, collapse };
}

/**
 * Every outcome is shown by its row and read out through one live region, never in a toast: on
 * this tall page a toast covers row content.
 */
export function useAnnouncer() {
  const [announcement, setAnnouncement] = useState('');
  const pending = useRef<CancelDelay | undefined>(undefined);
  const mounted = useRef(false);

  // A row's request can finish after the panel closed: nobody is left to read that outcome, and a
  // sentence still waiting must not outlive the panel.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      pending.current?.();
    };
  }, []);

  const announce = useCallback<Announce>((message) => {
    if (!mounted.current) return;
    // Cleared first, so the same sentence twice in a row is still read twice; a newer sentence
    // replaces one still waiting.
    setAnnouncement('');
    pending.current?.();
    pending.current = afterDelay(() => setAnnouncement(message), 60);
  }, []);

  return { announcement, announce };
}
