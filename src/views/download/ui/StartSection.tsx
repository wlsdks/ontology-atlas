import { RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { PAGE_COLUMN, PAGE_GUTTER } from '@/shared/lib/public-pages/gateway-frame';
import { useSurfaceSwap } from '@/shared/lib/render-timing/use-presence';
import { useHydrated } from '@/shared/lib/render-timing/use-hydrated';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { useMotionPaused } from '@/shared/motion/motion-pause';
import { MOTION } from '@/shared/motion/tokens';
import { controlClass } from '@/shared/ui/control-class';
import { MotionToggle } from '@/shared/ui/controls/motion-toggle';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { GATEWAY_SCREEN_PIXELS, gatewayScreenSrc, START_STATES } from '../model/gateway-screens';
import { SectionIntro } from './SectionIntro';

const SECTION = cn(PAGE_GUTTER, 'mt-[var(--gateway-section-gap)]', 'w-full scroll-mt-24');

/** Each state holds three choreography steps, so its sentence can be read before the next. */
const HOLD_MS = MOTION.choreography.duration * 1000 * 3;
const SWAP_MS = MOTION.settle.duration * 1000;
const LAST = START_STATES.length - 1;
/** How much of the stage must be on screen before it plays. */
const IN_VIEW_SHARE = 0.4;

/**
 * `still` is the prerendered stage and the one reduced motion keeps: the last state, every sentence
 * at full ink. `waiting` until the stage is in view, `playing` while it advances by itself, `held`
 * once it reached the end or a sentence was chosen.
 */
type StartPhase = 'still' | 'waiting' | 'playing' | 'held';

/**
 * Three states of the app from install to an agent reading the map, captured from the app, swapped in
 * one window beside the three sentences that name them. It plays once on view; the page's pause stops
 * it, a sentence shows its own state, and Replay plays it again.
 */
export function StartSection() {
  const t = useTranslations('download.start');
  const tRail = useTranslations('navRail');
  const tConnect = useTranslations('agentConnect');
  const tDoors = useTranslations('download.doors');
  const tMotion = useTranslations('download.motion');
  const locale = useLocale();
  const reduced = usePrefersReducedMotion();
  const paused = useMotionPaused();
  const stage = useRef<HTMLDivElement | null>(null);
  const [phase, setPhase] = useState<StartPhase>('waiting');
  const [active, setActive] = useState(0);
  const [swapped, setSwapped] = useState(false);
  const hydrated = useHydrated();
  const shown = reduced || !hydrated ? 'still' : phase;
  const current = shown === 'still' ? LAST : active;
  const { leaving } = useSurfaceSwap(current, SWAP_MS);

  useEffect(() => {
    const node = stage.current;
    if (shown !== 'waiting' || !node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        setPhase('playing');
      },
      { threshold: IN_VIEW_SHARE },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [shown]);

  useEffect(() => {
    if (shown !== 'playing' || paused) return;
    const timer = setTimeout(() => {
      if (active >= LAST) {
        setPhase('held');
        return;
      }
      setSwapped(true);
      setActive(active + 1);
    }, HOLD_MS);
    return () => clearTimeout(timer);
  }, [shown, paused, active]);

  const choose = (index: number) => {
    setSwapped(true);
    setActive(index);
    setPhase('held');
  };
  const replay = () => {
    setSwapped(true);
    setActive(0);
    setPhase('playing');
  };

  const rows = [
    { title: t('step1.title'), body: t('step1.body') },
    { title: t('step2.title'), body: t('step2.body') },
    {
      title: t('step3.title'),
      body: t('step3.body', { agents: tRail('agents'), mcp: tRail('mcp'), connect: tConnect('short.connect') }),
    },
  ];
  const interactive = shown !== 'still';

  return (
    <section id="start" data-testid="gateway-start-section" className={SECTION}>
      <div className={cn(PAGE_COLUMN, '@container min-w-0')}>
        <SectionIntro title={t('title')} />

        <div
          data-testid="gateway-start-stage"
          data-start-phase={shown}
          data-start-state={current}
          className="mt-8 grid min-w-0 gap-x-10 gap-y-6 @min-[52rem]:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] @min-[52rem]:items-center"
        >
          <div ref={stage} className="gateway-screen-stage grid min-w-0 [&>*]:[grid-area:1/1]">
            {START_STATES.map((file, index) => {
              const state = index === current ? 'active' : index === leaving ? 'leaving' : 'hidden';
              return (
                <div
                  key={file}
                  data-state={state}
                  aria-hidden={state !== 'active'}
                  className={cn(
                    'min-w-0 overflow-hidden rounded-[var(--radius-panel)] border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)]',
                    state === 'active' && 'relative z-[1]',
                    state === 'active' && swapped && 'gateway-screen-in',
                    state === 'leaving' && 'gateway-screen-out',
                    state === 'hidden' && 'invisible',
                  )}
                >
                  <img
                    src={gatewayScreenSrc(file, locale)}
                    width={GATEWAY_SCREEN_PIXELS.width / 2}
                    height={GATEWAY_SCREEN_PIXELS.height / 2}
                    alt={rows[index]!.title}
                    loading="lazy"
                    decoding="async"
                    className="block h-auto w-full"
                  />
                </div>
              );
            })}
          </div>

          <div className="min-w-0">
            <ul data-testid="gateway-start-steps" className="grid min-w-0 gap-1">
              {rows.map((row, index) => {
                const isCurrent = index === current;
                const ink = !interactive || isCurrent ? 'opacity-100' : 'opacity-50';
                const words = (
                  <>
                    <span className="block break-keep text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
                      {row.title}
                    </span>
                    <span className="mt-1.5 block max-w-[26rem] break-keep text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">
                      {row.body}
                    </span>
                  </>
                );
                return (
                  <li key={row.title} className="min-w-0">
                    {interactive ? (
                      <button
                        type="button"
                        data-testid={`gateway-start-step-${index}`}
                        aria-current={isCurrent ? 'step' : undefined}
                        onClick={() => choose(index)}
                        className={cn(
                          controlClass({ shape: 'row', hoverSurface: 'lift' }),
                          'block h-auto w-full rounded-card px-3 py-3 text-left transition-opacity',
                          ink,
                        )}
                      >
                        {words}
                      </button>
                    ) : (
                      <p data-testid={`gateway-start-step-${index}`} className="px-3 py-3">
                        {words}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
            <div className="mt-3 flex min-h-7 items-center px-3">
              {shown === 'playing' || shown === 'waiting' ? (
                <MotionToggle labels={{ pause: tMotion('pause'), play: tMotion('play') }} testId="gateway-start-motion-toggle" className="touch-hit-expand gap-1.5" />
              ) : null}
              {shown === 'held' ? (
                <button
                  type="button"
                  data-testid="gateway-start-replay"
                  onClick={replay}
                  className={controlClass({ shape: 'link', tone: 'secondary', hoverInk: 'strong', className: 'touch-hit-expand gap-1.5' })}
                >
                  <RotateCcw size={ICON_SIZE.sm} aria-hidden />
                  <span>{tDoors('replay')}</span>
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
