import { useEffect, useState, type ReactNode } from 'react';

import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';

import { CONSTELLATION_ARRIVAL_MS, MapConstellationArtwork } from './MapConstellationArtwork';
import { afterDelay } from '@/shared/lib/scheduling/sleep';

/**
 * The map before it has anything to draw: the constellation it will become, standing on the page
 * itself as in `FeatureStage`, with the start card under it as one centred group. The card is the
 * action, so hovering or focusing it engages the artwork. The artwork steps aside on a short window.
 */
export function MapStartStage({ showArt = true, children, ...rest }: {
  showArt?: boolean;
  children: ReactNode;
  [data: `data-${string}`]: string | undefined;
}) {
  const reduced = usePrefersReducedMotion();
  const [arriving, setArriving] = useState(true);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    const timer = afterDelay(() => setArriving(false), CONSTELLATION_ARRIVAL_MS);
    return () => timer();
  }, []);
  const engaged = !reduced && (hovered || focused);

  return (
    <div {...rest} className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center px-4">
      {showArt ? (
        <div
          // Hydration renders once before the preference is known; remounting draws the settled picture instead.
          key={reduced ? 'reduced' : 'moving'}
          data-map-start-art
          data-reduced-motion={reduced}
          aria-hidden
          className="relative mb-8 w-full max-w-[25rem] [@media(max-height:640px)]:hidden"
        >
          <MapConstellationArtwork arriving={!reduced && arriving} engaged={engaged} reduced={reduced} />
        </div>
      ) : null}
      <div
        className="flex w-full justify-center"
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      >
        {children}
      </div>
    </div>
  );
}
