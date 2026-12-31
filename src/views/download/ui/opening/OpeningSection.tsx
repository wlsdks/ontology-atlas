import { useRef, useSyncExternalStore, type ReactNode } from 'react';
import { Shuffle } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { useHydrated } from '@/shared/lib/render-timing/use-hydrated';
import { useMediaQuery } from '@/shared/lib/use-media-query';
import { Button } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { PHONE } from '../../lib/phone/width';
import { currentOpening, nextOpening, OPENINGS, SERVED_OPENING, watchOpening } from '../../lib/scene/openings';
import styles from './opening.module.css';
import { PlayControl } from './PlayControl';
import { useScene } from './use-scene';
import { useStageAboveControls } from './use-stage-above-controls';
import { useStagedOpening } from './use-staged-opening';

const TITLE_ID = 'download-claim';

/**
 * The first screen of /download: a headline, and in the same place under all four of them what Atlas is
 * and the file (`children`), then what the file needs (`terms`). A drawn scene plays behind the words.
 * The page is whole without a scene; one that cannot be fetched gives its place up and leaves only the
 * way to another. A phone shows `PhoneStory` instead, and fetches no scene here.
 */
export function OpeningSection({ children, terms }: { children: ReactNode; terms: ReactNode }) {
  const t = useTranslations('download');
  const words = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const hydrated = useHydrated();
  const isPhone = useMediaQuery(PHONE);
  const opening = useSyncExternalStore(watchOpening, currentOpening, () => SERVED_OPENING);
  // Before hydration ends this still holds the served opening, not the one the page chose.
  const { state, waiting, failed, press, point } = useScene(stage, useStagedOpening(hydrated && !isPhone ? opening : null, words));
  const isMissing = failed && !waiting;
  const controls = useRef<HTMLDivElement>(null);
  useStageAboveControls(stage, controls, opening);

  return (
    <section
      aria-labelledby={TITLE_ID}
      data-testid="download-opening"
      data-picture={isMissing ? 'missing' : undefined}
      className={styles.opening}
      onPointerMove={(event) => event.pointerType !== 'touch' && point(event)}
      onPointerLeave={() => point(null)}
    >
      <div ref={stage} data-testid="download-stage" data-scene={opening} className={styles.stage} />
      <div ref={words} className={styles.words}>
        <h1 id={TITLE_ID}>
          {OPENINGS.map((name) => (
            <span key={name} data-only={name} className={styles.only}>
              {/* The space keeps the four sentences apart for whoever reads the page without its styles. */}
              {t(`openings.${name}.title`)}{' '}
            </span>
          ))}
        </h1>
        {children}
        {terms}
      </div>
      <div ref={controls} className={styles.controls}>
        {isMissing ? null : (
          <p>
            {OPENINGS.map((name) => (
              <span key={name} data-only={name} className={styles.only}>
                {t(`openings.${name}.legend`)}
              </span>
            ))}
          </p>
        )}
        <span>
          {state ? <PlayControl state={state} disabled={waiting} onPress={press} testId="download-stage-play" /> : null}
          {hydrated ? (
            <Button variant="ghost" size="sm" data-testid="download-stage-another" className={styles.another} onClick={() => nextOpening(opening)}>
              <Shuffle size={ICON_SIZE.sm} aria-hidden />
              {t('files.opening.another')}
            </Button>
          ) : null}
        </span>
      </div>
    </section>
  );
}
