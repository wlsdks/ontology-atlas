import { useRef, useSyncExternalStore } from 'react';
import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { useHydrated } from '@/shared/lib/render-timing/use-hydrated';
import { currentOpening, SERVED_OPENING, watchOpening } from '../../lib/scene/openings';
import styles from './opening.module.css';
import { PlayControl } from './PlayControl';
import { useScene } from './use-scene';
import { useStagedOpening } from './use-staged-opening';

const TITLE_ID = 'download-shown-title';

/** The app's own window at work, under an opening that is a picture. Under the window opening it would only repeat it; without its scene it would head an empty room. */
export function WindowSection() {
  const t = useTranslations('download');
  const stage = useRef<HTMLDivElement>(null);
  const hydrated = useHydrated();
  const opening = useSyncExternalStore(watchOpening, currentOpening, () => SERVED_OPENING);
  const { state, waiting, failed, press } = useScene(stage, useStagedOpening(hydrated && opening !== 'window' ? 'window' : null), 0.5);
  return (
    <section aria-labelledby={TITLE_ID} hidden={failed && !waiting} data-testid="download-shown" className={cn(styles.besideWindow, 'overflow-x-clip px-6 pt-24 text-center')}>
      <h2 id={TITLE_ID} className="text-site-heading leading-site-heading font-[var(--font-weight-signature)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)] [text-wrap:balance]">
        {t('files.opening.shown.title')}
      </h2>
      <p className="mx-auto mt-4 max-w-[37.5rem] break-keep text-title leading-title text-[color:var(--color-text-secondary)] [text-wrap:balance]">{t('files.opening.shown.lead')}</p>
      <div ref={stage} data-testid="download-window" className={cn(styles.windowStage, 'relative text-left')} />
      <div className="mt-2 flex min-h-8 flex-wrap items-center justify-center gap-x-2 text-body leading-body text-[color:var(--color-text-tertiary)]">
        <p>{t('openings.window.legend')}</p>
        {state ? <PlayControl state={state} onPress={press} testId="download-window-play" /> : null}
      </div>
    </section>
  );
}
