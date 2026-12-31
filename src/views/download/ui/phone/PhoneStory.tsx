import { useMemo, useRef } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { useHydrated } from '@/shared/lib/render-timing/use-hydrated';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { useMediaQuery } from '@/shared/lib/use-media-query';
import { PHONE, TOO_LOW } from '../../lib/phone/width';
import { pictureFile } from '../../lib/play/pictures';
import type { SceneText } from '../../lib/scene/scene';
import { fetchReceipt } from '../opening/scenes';
import { Computer } from './Computer';
import styles from './phone-story.module.css';
import { useStory } from './use-story';

const TITLE_ID = 'download-phone-claim';

/**
 * The first part of /download on a phone, one picture the finger moves: a receipt is pulled out of the
 * machine, what was left out burns through it, and the slip flies to a computer, where it turns over
 * into the app's own report. The page scrolls as ever; only the picture stays while it does.
 */
export function PhoneStory() {
  const t = useTranslations('download');
  const locale = useLocale();
  const isPhone = useMediaQuery(PHONE);
  const isTooLow = useMediaQuery(TOO_LOW);
  const isStill = usePrefersReducedMotion() || isTooLow;
  const hydrated = useHydrated();
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLDivElement>(null);
  const glow = useRef<HTMLDivElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const place = useRef<HTMLDivElement>(null);
  const computer = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);

  const fetched = useMemo(() => {
    if (!isPhone || !hydrated) return null;
    const read: SceneText = (key, values) => t(`openings.receipt.${key}` as Parameters<typeof t>[0], values);
    return () =>
      fetchReceipt({
        text: read,
        letters: Object.values(t.raw('openings.receipt') as Record<string, string>).join(''),
        // Standing still, the picture has a place of its own under the words.
        textBottom: (host) => (isStill ? 0 : (words.current?.getBoundingClientRect().bottom ?? 0) - host.getBoundingClientRect().top),
      });
  }, [hydrated, isPhone, isStill, t]);
  useStory({ section, stage, words, glow, paper, place, computer, card }, fetched, isStill);

  return (
    <section ref={section} aria-labelledby={TITLE_ID} data-testid="download-phone-story" className={styles.story}>
      <div className={styles.pinned}>
        <div ref={glow} aria-hidden className={styles.glow} />
        <div ref={words} className={styles.words}>
          <div>
            {/* The document's own h1 stands in the wide opening; only one of the two is ever shown. */}
            <p role="heading" aria-level={1} id={TITLE_ID}>
              {t('phone.title')}
            </p>
            <p>{t('phone.what')}</p>
          </div>
          <div>
            <h2>{t('phone.left.title')}</h2>
            <p>{t('phone.left.text')}</p>
          </div>
          <div>
            <h2>{t('phone.computer.title')}</h2>
            <p>
              <span>{t('phone.computer.text')}</span> <span data-for="handheld">{t('phone.computer.send')}</span>
            </p>
          </div>
        </div>
        <div ref={stage} data-testid="download-phone-stage" className={styles.stage} />
        <div ref={paper} data-testid="download-phone-slip" aria-hidden className={styles.paper} />
        <div ref={place} className={styles.place}>
          <Computer ref={computer} className={styles.computer} />
          <div ref={card} data-testid="download-phone-card" className={styles.card}>
            <img src={pictureFile('report', locale)} width={358} height={272} alt={t('window.alt')} loading="lazy" decoding="async" />
          </div>
        </div>
      </div>
    </section>
  );
}
