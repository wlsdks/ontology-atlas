import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { Pause, Play, RotateCcw, Shuffle } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { Button } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { currentOpening, nextOpening, SERVED_OPENING, watchOpening, type Opening } from '../../lib/scene/openings';
import { playScene, type PlayState, type ScenePlayer } from '../../lib/scene/scene-player';
import type { Scene } from '../../lib/scene/scene';

/** Puts one opening on the stage. It is fetched when it is chosen, so a visit pays for one scene. */
export type StageOpening = (opening: Opening, stage: HTMLElement, textBottom: () => number) => Promise<Scene>;

const CONTROL = {
  ready: { icon: Play, label: 'play' },
  playing: { icon: Pause, label: 'pause' },
  resting: { icon: RotateCcw, label: 'replay' },
} as const satisfies Record<PlayState, unknown>;

/**
 * The moving picture behind the first screen of /download, and its two controls. The page is whole
 * without it: a scene that cannot be fetched leaves the stage empty and shows no control for it.
 */
export function OpeningStage({ stageOpening, text }: { stageOpening: StageOpening; text: RefObject<HTMLElement | null> }) {
  const t = useTranslations('download.files.opening');
  const opening = useSyncExternalStore(watchOpening, currentOpening, () => SERVED_OPENING);
  const still = usePrefersReducedMotion();
  const stage = useRef<HTMLDivElement>(null);
  const player = useRef<ScenePlayer | null>(null);
  const [state, setState] = useState<PlayState | null>(null);

  useEffect(() => {
    const host = stage.current;
    // The first pass after hydration still holds the served opening, not the one the page chose.
    if (!host || opening !== currentOpening()) return;
    let left = false;
    const textBottom = () => (text.current ? text.current.getBoundingClientRect().bottom - host.getBoundingClientRect().top : 0);
    const resized = new ResizeObserver(() => player.current?.redraw());
    void Promise.all([stageOpening(opening, host, textBottom), document.fonts.ready]).then(
      ([scene]) => {
        if (left) {
          scene.destroy?.();
          return;
        }
        player.current = playScene(scene, { view: host, onState: setState, still });
        resized.observe(host);
      },
      () => setState(null),
    );
    return () => {
      left = true;
      resized.disconnect();
      player.current?.destroy();
      player.current = null;
      host.replaceChildren();
    };
  }, [opening, stageOpening, still, text]);

  const control = state ? CONTROL[state] : null;
  return (
    <>
      <div
        ref={stage}
        data-testid="download-stage"
        data-scene={opening}
        className="absolute inset-0"
        onPointerMove={(event) => {
          if (event.pointerType !== 'mouse') return;
          const box = event.currentTarget.getBoundingClientRect();
          player.current?.point({ x: event.clientX - box.left, y: event.clientY - box.top });
        }}
        onPointerLeave={() => player.current?.point(null)}
      />
      <div className="absolute inset-x-0 bottom-3 z-1 flex min-h-8 justify-center gap-2">
        {control ? (
          <>
            <Button variant="ghost" size="sm" data-testid="download-stage-play" onClick={() => player.current?.press()}>
              <control.icon size={ICON_SIZE.sm} aria-hidden />
              {t(control.label)}
            </Button>
            <Button variant="ghost" size="sm" data-testid="download-stage-another" onClick={() => nextOpening(opening)}>
              <Shuffle size={ICON_SIZE.sm} aria-hidden />
              {t('another')}
            </Button>
          </>
        ) : null}
      </div>
    </>
  );
}
