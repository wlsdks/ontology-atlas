import { useSyncExternalStore } from 'react';

import type { WindowSize } from '../model/body';

let last: WindowSize = { width: 0, height: 0 };

function read(): WindowSize {
  if (last.width !== window.innerWidth || last.height !== window.innerHeight) last = { width: window.innerWidth, height: window.innerHeight };
  return last;
}

function subscribe(onChange: () => void) {
  window.addEventListener('resize', onChange);
  return () => window.removeEventListener('resize', onChange);
}

export const useWindowSize = (): WindowSize => useSyncExternalStore(subscribe, read, () => last);
