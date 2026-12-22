import { useBlocker } from '@tanstack/react-router';
import { useSyncExternalStore } from 'react';

import { closeFrontLayerOnBack, hasOpenLayer, subscribeOpenLayers } from '@/shared/lib/overlays/escape-layers';

/**
 * Back means the place a person was just at, so over a dialog it closes the dialog and leaves the
 * screen behind as it was. Without this one press took the dialog and a step behind it.
 */
export function BackClosesLayer() {
  const open = useSyncExternalStore(subscribeOpenLayers, hasOpenLayer, () => false);
  useBlocker({
    shouldBlockFn: ({ action }) => action === 'BACK' && closeFrontLayerOnBack(),
    // With nothing open there is no blocker at all, so a move stays as immediate as it was.
    disabled: !open,
    enableBeforeUnload: false,
  });
  return null;
}
