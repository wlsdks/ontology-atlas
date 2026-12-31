import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';
import { useNavigate } from '@tanstack/react-router';
import { useCommittedAddress } from '@/shared/lib/navigation/use-committed-address';
import { cancelMapNavigation, isBeforeMapPress, useMapNavigationPending } from '@/shared/lib/navigation/map-navigation-pending';
import { keepCanvasesIn } from '@/shared/lib/map-canvas/release-canvas';
import { keepScreen, type KeptScreen } from '@/shared/lib/navigation/kept-screen';
import { isMapCanvasRoute, stripLocalePrefix } from '@/shared/lib/navigation/nav-destination';
import { cn } from '@/shared/lib/cn';
import { useDelayedVisible } from '@/shared/lib/render-timing/use-presence';
import { Button, Surface } from '@/shared/ui';
import { MapEntryLoadingScene } from '@/shared/ui/fallbacks/map-entry-loading-visual';
import { addressOfText } from '@/shared/lib/navigation/app-address';

/** Until then the screen being left is a better sight than a wait: the map draws within this on most ways to it. */
const WAIT_SHOWN_AFTER_MS = 900;

export function MapNavigationOverlay() {
  const pending = useMapNavigationPending();
  const navigate = useNavigate({ from: '/$locale' });
  const t = useTranslations('mapEntry');
  const pathname = stripLocalePrefix(useCommittedAddress().pathname);
  const arrived = useRef<number | null>(null);
  const sceneDue = useDelayedVisible(pending !== null, WAIT_SHOWN_AFTER_MS);
  const [sceneVisible, setSceneVisible] = useState(false);
  if (sceneDue && !sceneVisible) setSceneVisible(true);
  const isMapInPlace = isMapCanvasRoute(pathname);
  // The screen being left stands whole until the map has drawn, also once the map is in its place.
  const kept = useRef<KeptScreen | null>(null);
  const keptHost = useRef<HTMLDivElement>(null);
  const holdKept = useCallback((host: HTMLDivElement) => {
    keptHost.current = host;
    const giveUp = keepCanvasesIn(host);
    return () => {
      giveUp();
      keptHost.current = null;
    };
  }, []);
  const pendingId = pending?.id ?? null;
  useLayoutEffect(() => {
    if (pendingId === null) return;
    kept.current = keepScreen();
    return () => {
      kept.current?.letGo();
      kept.current = null;
    };
  }, [pendingId]);
  useLayoutEffect(() => {
    if (isMapInPlace && keptHost.current) kept.current?.layInto(keptHost.current);
  }, [isMapInPlace]);
  useEffect(() => () => cancelMapNavigation(), []);
  useEffect(() => {
    if (!pending) { arrived.current = null; return; }
    if (isMapCanvasRoute(pathname)) { arrived.current = pending.id; return; }
    if (arrived.current === pending.id || !isBeforeMapPress(pending, pathname)) cancelMapNavigation(pending.id);
  }, [pathname, pending]);
  return (
    // Over the map alone, on its own ground, or while it takes long over the page: the conversation and the status bar stay as they are.
    <Surface open={pending !== null && (isMapInPlace || sceneVisible)} motion="overlay" data-testid="map-navigation-wait" data-map-navigation-phase={pending?.phase}
      onExited={() => setSceneVisible(false)}
      data-map-navigation-scene={sceneVisible ? 'shown' : 'held'}
      className={cn("fixed left-[var(--app-nav-rail-width)] z-30 flex flex-col items-center justify-center",
        sceneVisible
          ? "bottom-[var(--app-status-bar-height,0px)] right-[max(var(--app-page-right-room,0px),var(--app-right-dock-width,0px))] top-0"
          : "bottom-[calc(var(--app-status-bar-height,0px)+var(--page-sheet-gap))] right-[max(var(--page-sheet-gap),var(--app-right-dock-width,0px))] top-[var(--app-title-bar-height)] rounded-b-page bg-[color:var(--color-map-ground)]",
        // Over the map's first frame it stands at once; over a screen that waits long it comes in.
        isMapInPlace && "data-[surface-state=entered]:animate-none")}>
      <div ref={holdKept} inert aria-hidden data-testid="map-navigation-kept" />
      {sceneVisible ? (
        <div className="map-overlay-in relative w-full flex-1 bg-[color:var(--color-canvas)]">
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
