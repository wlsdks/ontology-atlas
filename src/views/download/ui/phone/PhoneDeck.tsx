import { useRef, type CSSProperties } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { useMediaQuery } from '@/shared/lib/use-media-query';
import { PHONE_SLOTS, PHONE_WIDTH, type ChapterId } from '../../lib/play/chapters';
import { pictureFile } from '../../lib/play/pictures';
import { pictureLocale } from '../../lib/play/places';
import { PHONE, TOO_LOW } from '../../lib/phone/width';
import { Computer } from './Computer';
import styles from './phone-deck.module.css';
import { useDeck } from './use-deck';

interface Card {
  id: ChapterId;
  /** Which of the chapter's lines the card shows. */
  line: 'step1' | 'step2' | 'step3' | 'several';
  picture: string;
  /** The picture's height where it is another chapter's. */
  height?: number;
  /** The part of the picture on the card, from the first pixel to the last: every card is as high, and none ends inside a row. */
  shows: readonly [from: number, to: number] | Record<'ko' | 'en', readonly [from: number, to: number]>;
  /** The light's middle on the card, in shares of it. */
  light: readonly [x: number, y: number];
}

const CARDS: readonly Card[] = [
  { id: 'tasks', line: 'several', picture: 'part-everyTask', height: PHONE_SLOTS.accounts, shows: [63, 308], light: [0.45, 0.5] },
  { id: 'waiting', line: 'step2', picture: 'part-ask', shows: [0, 243], light: [0.34, 0.82] },
  { id: 'report', line: 'step1', picture: 'part-report', shows: { ko: [12, 274], en: [1, 247] }, light: [0.5, 0.31] },
  { id: 'overlap', line: 'step3', picture: 'part-map', shows: [115, 377], light: [0.5, 0.8] },
  { id: 'merge', line: 'step1', picture: 'part-clean', shows: [33, 295], light: [0.62, 0.55] },
  { id: 'accounts', line: 'step2', picture: 'part-accounts', shows: [0, 262], light: [0.5, 0.42] },
];

/**
 * The Overview's six subjects on a phone, one picture the finger moves: each subject's card comes up
 * and lies down on the ones before it, and at the end the whole pile goes into a computer.
 */
export function PhoneDeck() {
  const t = useTranslations('overview.chapters');
  const tPhone = useTranslations('download.phone');
  const locale = useLocale();
  const isPhone = useMediaQuery(PHONE);
  const isTooLow = useMediaQuery(TOO_LOW);
  const isStill = usePrefersReducedMotion() || isTooLow;
  const section = useRef<HTMLElement>(null);
  const computer = useRef<HTMLDivElement>(null);
  useDeck(section, computer, isPhone && !isStill);

  return (
    <section ref={section} aria-label={t('label')} data-testid="overview-phone-deck" className={styles.deck}>
      <div className={styles.pinned}>
        <div data-part="glow" aria-hidden className={styles.glow} />
        {CARDS.map(({ id, line, picture, height = PHONE_SLOTS[id], shows, light: [x, y] }) => {
          const [from, to] = 'ko' in shows ? shows[pictureLocale(locale)] : shows;
          return (
            <div key={id} data-stop={id} className={styles.stop}>
              <div data-part="words" className={styles.words}>
                <h2>
                  {t(`${id}.head1`)} <br />
                  {t(`${id}.head2`)}
                </h2>
                <p>{t(`${id}.${line}`)}</p>
              </div>
              <div className={styles.place}>
                <div data-part="card" aria-hidden className={styles.card} style={{ '--from': from, '--to': to, '--light-x': `${x * 100}%`, '--light-y': `${y * 100}%` } as CSSProperties}>
                  <img src={pictureFile(picture, locale)} width={PHONE_WIDTH} height={height} alt="" loading="lazy" decoding="async" />
                </div>
              </div>
            </div>
          );
        })}
        <div data-stop="computer" className={styles.stop}>
          <div data-part="words" className={styles.words}>
            <h2>{tPhone('computer.title')}</h2>
            <p>
              <span>{tPhone('computer.text')}</span> <span data-for="handheld">{tPhone('computer.send')}</span>
            </p>
          </div>
          <div className={styles.place}>
            <Computer ref={computer} className={styles.computer} />
          </div>
        </div>
      </div>
    </section>
  );
}
