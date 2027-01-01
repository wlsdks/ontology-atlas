import { useRef } from 'react';
import { RotateCcw } from 'lucide-react';
import { useLocale, useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { useMediaQuery } from '@/shared/lib/use-media-query';
import { Button } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { measuredScenes } from '../../lib/core/places';
import { SCENES } from '../../lib/core/scenes';
import { PHONE, TOO_LOW } from '../../lib/phone/width';
import look from '../look.module.css';
import styles from './core-parts.module.css';
import { MenuBarPicture } from './MenuBarPicture';
import { ScenePicture } from './ScenePicture';
import { usePhoneTurns } from './use-phone-turns';
import { useWideTurns } from './use-wide-turns';

/** What the Overview calls each, and the systems it runs on where that is not all of them. */
const NAMES = { tickets: 'tickets', harness: 'architecture', computer: 'thisComputer', menuBar: 'menuBar', constellation: 'myConstellation' } as const;

const TITLE_ID = 'download-core-title';

/**
 * Five parts of the app that stay with a task after it was handed over, each by what it does there:
 * tickets, the harness, this computer, the menu bar and the constellation. Every picture is the real
 * app with the example shop. A wide page plays each once as it is reached; a phone's finger moves them
 * all as one picture that stays. Without motion, or without the page's code, each stands whole.
 */
export function CoreParts() {
  const t = useTranslations('download.core');
  const tName = useTranslations('overview.rest');
  const tReplay = useTranslations('download.files.opening');
  const locale = useLocale();
  const isPhone = useMediaQuery(PHONE);
  const isTooLow = useMediaQuery(TOO_LOW);
  const isReduced = usePrefersReducedMotion();
  const section = useRef<HTMLElement>(null);
  const measured = measuredScenes(locale);
  const form = isPhone ? 'phone' : 'wide';
  const { played, replay } = useWideTurns(section, measured, !isPhone && !isReduced);
  usePhoneTurns(section, measured, isPhone && !isReduced && !isTooLow);

  return (
    <div data-testid="download-core" className={styles.core}>
      <h2 id={TITLE_ID} className={cn(look.heading, styles.title)}>
        {t('title')}
      </h2>
      <p className={styles.legend}>{t('legend')}</p>
      <section ref={section} aria-labelledby={TITLE_ID} className={styles.way}>
        <div className={styles.pinned}>
          {SCENES.map((id) => (
            <article key={id} data-scene={id} data-played={played[id]} className={styles.scene}>
              <div data-glow aria-hidden className={styles.glow} />
              <div data-words className={styles.words}>
                <p className={styles.name}>
                  {tName(`${NAMES[id]}.name`)}
                  {id === 'tickets' || id === 'constellation' ? null : <small>{tName(`${NAMES[id]}.only`)}</small>}
                </p>
                <h3>{t(`${id}.title`)}</h3>
                <p>{t(`${id}.text`)}</p>
                <Button variant="ghost" size="sm" className={cn(styles.replay, played[id] !== 'over' && styles.off)} onClick={() => replay(id)}>
                  <RotateCcw size={ICON_SIZE.sm} aria-hidden />
                  {tReplay('replay')}
                </Button>
              </div>
              <div className={styles.place}>
                <div data-stage={id} role="img" aria-label={t(`${id}.alt`)} className={cn(styles.stage, id === 'menuBar' && styles.bare)}>
                  {id === 'menuBar' ? <MenuBarPicture form={form} locale={locale} /> : <ScenePicture scene={id} form={form} locale={locale} measured={measured[id][form]} />}
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
