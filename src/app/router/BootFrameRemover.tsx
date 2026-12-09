import { useEffect } from 'react';

/**
 * The boot frame of `index.html` stays until something stands in its place (a screen, or in the app the
 * launch cover, `ColdStartCover.tsx`), then goes in the same commit, so no frame is blank. Focus a person
 * put on it is handed to the screen's `#main` (`stand-in-focus-handoff.ts`).
 */
export function BootFrameRemover() {
  useEffect(() => {
    document.getElementById('boot')?.remove();
  }, []);
  return null;
}
