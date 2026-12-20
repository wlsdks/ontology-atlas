import { useCallback, useEffect, useState } from 'react';

import { isTerminalInstallStage, listenInstallProgress } from './acp-doctor';

/**
 * Terminal states only: a per-second number in a rail badge flickers. Reaching the destination
 * marks every finished install seen, so the badge, and the tile's way to Agent setup, stay gone.
 */
export function useInstallNotice(atDestination: boolean): {
  count: number;
  clear: () => void;
} {
  const [seenIds, setSeenIds] = useState<string[]>([]);

  const clear = useCallback(() => setSeenIds([]), []);
  // Seen at the destination: set during render, not in an effect, so no extra frame shows the count.
  if (atDestination && seenIds.length > 0) setSeenIds([]);

  useEffect(() => {
    let alive = true;
    let stop: (() => void) | null = null;
    void listenInstallProgress(null, (progress) => {
      // The adapter fetch ends inside the chat panel, which says so itself; a rail badge would repeat it.
      if (!alive || progress.job === 'adapter' || !isTerminalInstallStage(progress.stage)) return;
      setSeenIds((current) =>
        current.includes(progress.runtimeId) ? current : [...current, progress.runtimeId],
      );
    }).then((unlisten) => {
      if (alive) stop = unlisten;
      else unlisten();
    });
    return () => {
      alive = false;
      stop?.();
    };
  }, []);

  return { count: atDestination ? 0 : seenIds.length, clear };
}
