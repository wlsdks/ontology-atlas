import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';
import { useNavigate } from '@tanstack/react-router';
import { useCommittedAddress } from '@/shared/lib/navigation/use-committed-address';
import { cancelMapNavigation, useMapNavigationPending } from '@/shared/lib/navigation/map-navigation-pending';
import { resolveActiveNavDestination, stripLocalePrefix } from '@/shared/lib/navigation/nav-destination';
import { readCrossfadeBudgetMs } from '@/shared/lib/navigation/route-view-transition';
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
  useEffect(() => () => cancelMapNavigation(), []);
  useEffect(() => {
    if (!pending) { arrived.current = null; return; }
    if (resolveActiveNavDestination(pathname) === 'map') { arrived.current = pending.id; return; }
    const from = pending.from.split(/[?#]/, 1)[0].replace(/\/$/, '');
    if (arrived.current === pending.id || pathname.replace(/\/$/, '') !== from) cancelMapNavigation(pending.id);
  }, [pathname, pending]);
  return (
    <Surface open={pending !== null} motion="overlay" data-testid="map-navigation-wait" data-map-navigation-phase={pending?.phase}
      onExited={() => setSceneVisible(false)}
      data-map-navigation-scene={sceneVisible ? 'shown' : 'held'}
      className="fixed inset-y-0 left-0 right-0 z-30 flex flex-col items-center justify-center bg-[color:var(--color-canvas)] px-6 pb-[var(--topology-mobile-bottom-tab-reserve)] lg:left-[var(--app-nav-rail-width)] lg:pb-0">
      {sceneVisible ? (
        <div className="relative w-full flex-1">
          <MapEntryLoadingScene
            title={t('mapComing')}
            description={pending?.phase === 'stalled' ? t('takingLonger') : t('loadingDetail')}
            action={
              <Button variant="ghost" size="sm" className="atlas-touch-floor" onClick={() => {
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
