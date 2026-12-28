import { useRef, useSyncExternalStore, type ReactNode } from 'react';
import { Shuffle } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { useHydrated } from '@/shared/lib/render-timing/use-hydrated';
import { Button } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { currentOpening, nextOpening, OPENINGS, SERVED_OPENING, watchOpening } from '../../lib/scene/openings';
import styles from './opening.module.css';
import { PlayControl } from './PlayControl';
import { useScene } from './use-scene';
import { useStageAboveControls } from './use-stage-above-controls';
import { useStagedOpening } from './use-staged-opening';

/**
 * The first screen of /download: one of five moving pictures behind the headline that goes with it,
 * and in the same place in all five what Atlas is and the file (`children`). The page is whole
 * without the picture; a scene that cannot be fetched leaves the stage empty and only the way to another.
 */
export function OpeningSection({ children }: { children: ReactNode }) {
  const t = useTranslations('download');
  const words = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const hydrated = useHydrated();
  const opening = useSyncExternalStore(watchOpening, currentOpening, () => SERVED_OPENING);
  // Before hydration ends this still holds the served opening, not the one the page chose.
  const { state, waiting, failed, press, point } = useScene(stage, useStagedOpening(hydrated ? opening : null, words));

  const controls = useRef<HTMLDivElement>(null);
  useStageAboveControls(stage, controls);

  return (
    <section
      data-testid="download-opening"
      className={styles.opening}
      onPointerMove={(event) => event.pointerType !== 'touch' && point(event)}
      onPointerLeave={() => point(null)}
    >
      <div ref={stage} data-testid="download-stage" data-scene={opening} className="absolute inset-0 isolate" />
      <div className={cn(styles.words, 'pointer-events-none relative z-1 px-6 text-center')}>
        <div ref={words} className="*:pointer-events-auto">
          <h1 className="mx-auto w-fit text-site-claim leading-site-claim font-[var(--font-weight-signature)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)] [text-wrap:balance]">
            {OPENINGS.map((name) => (
              <span key={name} data-only={name} className={styles.only}>
                {t(`openings.${name}.title`)}
              </span>
            ))}
          </h1>
          {children}
        </div>
      </div>
      <div ref={controls} className={cn(styles.controls, 'absolute inset-x-6 bottom-3 z-1 flex min-h-8 flex-wrap items-center justify-center gap-x-2 text-body leading-body text-[color:var(--color-text-tertiary)]')}>
        {failed && !waiting ? null : (
          <p>
            {OPENINGS.map((name) => (
              <span key={name} data-only={name} className={styles.only}>
                {t(`openings.${name}.legend`)}
              </span>
            ))}
          </p>
        )}
        {state ? <PlayControl state={state} disabled={waiting} onPress={press} testId="download-stage-play" /> : null}
        {state || failed ? (
          <Button variant="ghost" size="sm" data-testid="download-stage-another" onClick={() => nextOpening(opening)}>
            <Shuffle size={ICON_SIZE.sm} aria-hidden />
            {t('files.opening.another')}
          </Button>
        ) : null}
      </div>
    </section>
  );
}
