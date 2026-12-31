import { useCallback, useEffect, useRef } from 'react';

import { armMapLayoutMorph } from '@/shared/lib/map-canvas/map-layout-morph-store';
import { useMapView, writeMapView } from '@/shared/lib/preferences/map-view-preferences';

/**
 * A lens only Flat draws. The answer leads there, for a press that opens it. An address that arrives
 * with the lens on another view lands on Flat; picking Hex or Neural while it is open closes it.
 */
export function useLensOnFlat(isOpen: boolean, close: () => void): () => void {
  const view = useMapView();
  const viewSeen = useRef<string | null>(null);
  useEffect(() => {
    const was = viewSeen.current;
    viewSeen.current = view;
    if (!isOpen || view === 'flat') return;
    if (was === null || was === view) writeMapView('flat');
    else close();
  }, [isOpen, view, close]);
  useEffect(() => {
    if (!isOpen) viewSeen.current = null;
  }, [isOpen]);
  return useCallback(() => {
    if (view === 'flat') return;
    armMapLayoutMorph();
    writeMapView('flat');
  }, [view]);
}
