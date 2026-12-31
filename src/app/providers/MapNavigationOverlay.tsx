import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';
import { useNavigate } from '@tanstack/react-router';
import { useCommittedAddress } from '@/shared/lib/navigation/use-committed-address';
import { cancelMapNavigation, isBeforeMapPress, useMapNavigationPending } from '@/shared/lib/navigation/map-navigation-pending';
import { isMapCanvasRoute, stripLocalePrefix } from '@/shared/lib/navigation/nav-destination';
import { cn } from '@/shared/lib/cn';
import { readCrossfadeBudgetMs } from '@/shared/lib/navigation/route-crossfade';
import { SKELETON_DELAY_MS, useDelayedVisible } from '@/shared/lib/render-timing/use-presence';
import { Button, Surface } from '@/shared/ui';
import { MapEntryLoadingScene } from '@/shared/ui/fallbacks/map-entry-loading-visual';
import { addressOfText } from '@/shared/lib/navigation/app-address';

export function MapNavigationOverlay() {
  const pending = useMapNavigationPending();
  const navigate = useNavigate({ from: '/$locale' });
  const t = useTranslations('mapEntry');
  const pathname = stripLocalePrefix(useCommittedAddress().pathname);
  const arrived = useRef<number | null>(null);
  const sceneDue = useDelayedVisible(pending !== null, readCrossfadeBudgetMs() + SKELETON_DELAY_MS);
  const [sceneVisible, setSceneVisible] = useState(false);
  if (sceneDue && !sceneVisible) setSceneVisible(true);
  // The screen being left stands whole until the map is in its place, whose ground this is until it has drawn.
  const isMapInPlace = isMapCanvasRoute(pathname);
  useEffect(() => () => cancelMapNavigation(), []);
  useEffect(() => {
    if (!pending) { arrived.current = null; return; }
    if (isMapCanvasRoute(pathname)) { arrived.current = pending.id; return; }
    if (arrived.current === pending.id || !isBeforeMapPress(pending, pathname)) cancelMapNavigation(pending.id);
  }, [pathname, pending]);
  return (
    // Over the page alone: the conversation and the status bar stay as they are while the map comes.
    <Surface open={pending !== null && (isMapInPlace || sceneVisible)} motion="overlay" data-testid="map-navigation-wait" data-map-navigation-phase={pending?.phase}
      onExited={() => setSceneVisible(false)}
      data-map-navigation-scene={sceneVisible ? 'shown' : 'held'}
      className={cn("fixed bottom-[var(--app-status-bar-height,0px)] left-[var(--app-nav-rail-width)] right-[var(--app-page-right-room,0px)] top-0 z-30 flex flex-col items-center justify-center bg-[color:var(--color-canvas)] px-6",
        // Over the map's first frame it stands at once; over a screen that waits long it comes in.
        isMapInPlace && "data-[surface-state=entered]:animate-none")}>
      {sceneVisible ? (
        <div className="relative w-full flex-1">
          <MapEntryLoadingScene
            title={t('mapComing')}
            description={pending?.phase === 'stalled' ? t('takingLonger') : t('loadingDetail')}
            action={
              <Button variant="ghost" size="sm" onClick={() => {
                const from = pending?.from;
                cancelMapNavigation();
                if (from) void navigate({ ...addressOfText(from), replace: true });
              }}>{t('returnToPrevious')}</Button>
            }
          />
        </div>
      ) : null}
    </Surface>
  );
}
