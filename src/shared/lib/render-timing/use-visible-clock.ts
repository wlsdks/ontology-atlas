import { useEffect, useState } from 'react';

/**
 * "Now" for a screen that states times relative to it ("5 minutes ago"), moved every `tickMs`
 * while the page is visible. A hidden page owns no timer, so the clock never wakes a window
 * nobody sees; coming back reads the clock at once, so the first frame shown is already right.
 */
export function useVisibleClock(tickMs: number): number {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    let timer: number | undefined;
    const start = () => {
      if (timer === undefined) timer = window.setInterval(() => setNowMs(Date.now()), tickMs);
    };
    const stop = () => {
      window.clearInterval(timer);
      timer = undefined;
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        stop();
        return;
      }
      setNowMs(Date.now());
      start();
    };
    if (document.visibilityState !== 'hidden') start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [tickMs]);
  return nowMs;
}
