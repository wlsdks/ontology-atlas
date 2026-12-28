import { useEffect, useRef } from 'react';

const AT_MOST_EVERY_MS = 10_000;

/** While an agent is missing, `look` runs as the person comes back to the window: they may have installed it meanwhile. */
export function useFindsInstalled(isMissing: boolean, look: () => Promise<void>): void {
  const lookedAt = useRef(-Infinity);
  useEffect(() => {
    if (!isMissing) return undefined;
    const cameBack = () => {
      if (document.visibilityState !== 'visible' || Date.now() - lookedAt.current < AT_MOST_EVERY_MS) return;
      lookedAt.current = Date.now();
      void look();
    };
    window.addEventListener('focus', cameBack);
    document.addEventListener('visibilitychange', cameBack);
    return () => {
      window.removeEventListener('focus', cameBack);
      document.removeEventListener('visibilitychange', cameBack);
    };
  }, [isMissing, look]);
}
