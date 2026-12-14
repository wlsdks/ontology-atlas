import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { IconButton } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { createHeroMotionPlayer, type HeroMotionPlayer, type HeroMotionState } from '../../lib/hero-motion/hero-motion-player';
import {
  boxIn,
  clipTo,
  clipWithout,
  HERO_MOTION_STEPS,
  heroMotionTracks,
  PATCH_SHARE,
  patchPicture,
  placeIn,
  type HeroMotionFacts,
} from '../../lib/hero-motion/hero-motion-timeline';

const LAYER = 'pointer-events-none absolute';
/** The picture's own pixels; a picture that fails shows its alt in the page's quiet ink. */
const PICTURE = 'absolute inset-0 block h-full w-full break-keep text-body leading-body text-[color:var(--color-text-tertiary)]';

/** still: no script or reduced motion; otherwise the player's state. */
type Motion = 'still' | HeroMotionState;

/**
 * The hero's motion over two real pictures of the app on this repository, the resting map and the
 * same map with Meaning write safety open: the commit lands under a veil, each amber-ringed concept
 * is set down through it with a ring going out, the veil lifts, a pointer presses the concept, the
 * map takes the camera step the app took under the window's surfaces, which stay put, the open map
 * fades in as it arrives, the panel arrives and its changed line is outlined. It plays once, the
 * first time it is seen, and holds its last frame; a step replays from its beat, and the button
 * pauses, resumes or replays. It pauses out of view and in a hidden tab. Reduced motion and a page
 * without scripts show only the last frame.
 */
export function HeroMotion({
  facts,
  mapSrc,
  openSrc,
  alt,
  aside,
}: {
  facts: HeroMotionFacts;
  mapSrc: string;
  openSrc: string;
  alt: string;
  /** A last item for the strip, after the steps. */
  aside?: ReactNode;
}) {
  const t = useTranslations('download.hero.motion');
  const reduced = usePrefersReducedMotion();
  const stageRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const player = useRef<HeroMotionPlayer | null>(null);
  const [motion, setMotion] = useState<Motion>('still');
  const [inView, setInView] = useState(false);
  const [tabVisible, setTabVisible] = useState(true);
  const [visitorPaused, setVisitorPaused] = useState(false);
  const allowed = inView && tabVisible && !visitorPaused;

  useEffect(() => {
    const stage = stageRef.current;
    const strip = stripRef.current;
    if (reduced || !stage || !strip || typeof stage.animate !== 'function') return undefined;
    const created = createHeroMotionPlayer(
      heroMotionTracks(facts),
      (track) =>
        (track.layer === 'step' ? strip : stage).querySelector<HTMLElement>(
          `[data-hero-layer="${track.layer}"]${track.index === undefined ? '' : `[data-hero-index="${track.index}"]`}`,
        ),
      setMotion,
    );
    player.current = created;
    return () => {
      created.cancel();
      player.current = null;
      setMotion('still');
    };
  }, [facts, reduced]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(([entry]) => setInView(Boolean(entry?.isIntersecting)), { threshold: 0.4 });
    observer.observe(stage);
    const onVisibility = () => setTabVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const live = motion !== 'still';
  useEffect(() => {
    if (live) player.current?.setAllowed(allowed);
  }, [allowed, live]);

  const playFrom = (timeMs: number) => {
    setVisitorPaused(false);
    player.current?.playFrom(timeMs);
  };

  const onToggle = () => {
    if (motion === 'done') playFrom(0);
    else setVisitorPaused((value) => !value);
  };
  const toggleLabel = motion === 'done' ? t('replay') : visitorPaused ? t('play') : t('pause');
  const ToggleIcon = motion === 'done' ? RotateCcw : visitorPaused ? Play : Pause;

  const pointer = placeIn(facts, facts.target);
  const changed = boxIn(facts, {
    x: facts.changed.x - 6,
    y: facts.changed.y - 4,
    width: facts.changed.width + 12,
    height: facts.changed.height + 8,
  });

  return (
    <div className="overview-hero-motion flex flex-col gap-2">
      <div ref={stripRef} className="flex min-w-0 items-end gap-6">
        <ol aria-label={t('label')} className="flex min-w-0 flex-1 flex-wrap gap-x-7 gap-y-2">
          {HERO_MOTION_STEPS.map((step, index) => {
            const label = (
              <>
                <span className="mr-2 font-mono text-[color:var(--color-text-tertiary)] tabular-nums">{index + 1}</span>
                {t(`steps.${step.id}`)}
              </>
            );
            return (
              <li key={step.id} className="flex min-w-0 flex-col gap-2">
                {live ? (
                  <button
                    type="button"
                    data-testid={`gateway-hero-step-${step.id}`}
                    onClick={() => playFrom(step.fromMs)}
                    className="touch-hit-expand break-keep text-left text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-secondary)] transition-colors hover:text-[color:var(--color-text-primary)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]"
                  >
                    {label}
                  </button>
                ) : (
                  <span className="break-keep text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-secondary)]">{label}</span>
                )}
                <span aria-hidden className="block h-0.5 overflow-hidden rounded-full bg-[color:var(--color-border-soft)]">
                  <span
                    data-hero-layer="step"
                    data-hero-index={index}
                    className={cn(
                      'block h-full w-full origin-left rounded-full bg-[color:var(--color-text-secondary)]',
                      index < HERO_MOTION_STEPS.length - 1 && 'opacity-0',
                    )}
                  />
                </span>
              </li>
            );
          })}
        </ol>
        {aside ? <div className="shrink-0 pb-2.5">{aside}</div> : null}
        {live && !reduced ? (
          <IconButton
            data-testid="gateway-hero-motion-toggle"
            label={toggleLabel}
            aria-pressed={motion === 'done' ? undefined : visitorPaused}
            onClick={onToggle}
            className="mb-0.5 shrink-0"
          >
            <ToggleIcon size={ICON_SIZE.md} aria-hidden />
          </IconButton>
        ) : null}
      </div>

      <div className="relative w-full overflow-hidden rounded-[var(--radius-panel)] border border-[color:var(--color-border-soft)] bg-[color:var(--color-map-ground)] shadow-[var(--shadow-elevation-3)]">
        <div
          ref={stageRef}
          data-testid="gateway-hero-motion"
          data-hero-motion={motion}
          className="relative aspect-[1240/664] w-full overflow-hidden"
        >
          <img
            data-hero-layer="map"
            src={mapSrc}
            width={facts.window.width}
            height={facts.window.height}
            alt=""
            aria-hidden
            decoding="async"
            className={cn(PICTURE, 'origin-top-left')}
            style={{ clipPath: clipWithout(facts, [...facts.chrome, ...facts.restChrome]) }}
          />
          <div data-hero-layer="veil" className={cn(LAYER, 'inset-0 opacity-0')}>
            <div className="h-full w-full bg-[color:var(--color-canvas)] opacity-70" />
          </div>
          {facts.stale.map((point, index) => (
            <span
              key={`${point.x}-${point.y}`}
              className={cn(LAYER, '-translate-x-1/2 -translate-y-1/2')}
              style={{ ...placeIn(facts, point), width: `${PATCH_SHARE * 100}%` }}
            >
              <span data-hero-layer="patch" data-hero-index={index} className="relative block aspect-square w-full overflow-hidden rounded-full opacity-0">
                <img src={mapSrc} alt="" aria-hidden decoding="async" className="absolute block h-auto max-w-none" style={patchPicture(facts, point)} />
              </span>
            </span>
          ))}
          {facts.chrome.map((rect) => (
            <img
              key={`${rect.x}-${rect.y}`}
              src={mapSrc}
              alt=""
              aria-hidden
              decoding="async"
              className={cn(PICTURE, 'pointer-events-none')}
              style={{ clipPath: clipTo(facts, rect) }}
            />
          ))}
          {facts.restChrome.map((rect, index) => (
            <img
              key={`${rect.x}-${rect.y}`}
              data-hero-layer="restChrome"
              data-hero-index={index}
              src={mapSrc}
              alt=""
              aria-hidden
              decoding="async"
              className={cn(PICTURE, 'pointer-events-none opacity-0')}
              style={{ clipPath: clipTo(facts, rect) }}
            />
          ))}
          <img
            data-testid="gateway-hero-picture-window"
            data-hero-layer="open"
            src={openSrc}
            width={facts.window.width}
            height={facts.window.height}
            alt={alt}
            fetchPriority="high"
            decoding="async"
            className={PICTURE}
            style={{ clipPath: clipWithout(facts, [facts.panel]) }}
          />
          <img
            data-hero-layer="panel"
            src={openSrc}
            width={facts.window.width}
            height={facts.window.height}
            alt=""
            aria-hidden
            decoding="async"
            className={PICTURE}
            style={{ clipPath: clipTo(facts, facts.panel, '1%') }}
          />
          <span
            data-hero-layer="changed"
            className={cn(LAYER, 'rounded-[var(--radius-chip)] border border-[color:var(--color-status-warning)]')}
            style={changed}
          />
          <span className={cn(LAYER, 'w-[1.6%]')} style={pointer}>
            <span data-hero-layer="pointer" className="block w-full opacity-0">
              <svg viewBox="0 0 16 20" className="block w-full" aria-hidden>
                <path
                  d="M1 1 L1 16 L5 12.5 L8 19 L10.5 18 L7.6 11.6 L13 11.6 Z"
                  fill="var(--color-text-primary)"
                  stroke="var(--color-canvas)"
                  strokeWidth="1.2"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
          </span>
        </div>
      </div>
    </div>
  );
}
