import type { ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { pictureFile } from '../../lib/play/pictures';
import { ShareLink } from './ShareLink';
import styles from './phone-day.module.css';

/** The app as it is on a computer, too wide for a phone: a finger moves it aside. */
export function PhoneScreen() {
  const t = useTranslations('overview.phone.screen');
  const locale = useLocale();
  return (
    <section aria-labelledby="overview-phone-screen" className={styles.screen}>
      <h2 id="overview-phone-screen">{t('title')}</h2>
      <p>{t('hint')}</p>
      <div role="region" aria-label={t('title')} tabIndex={0} data-testid="overview-phone-screen" className={styles.aside}>
        <img src={pictureFile('wide-report', locale)} width={1488} height={800} alt={t('alt')} loading="lazy" decoding="async" />
      </div>
      <p>{t('agents')}</p>
    </section>
  );
}

/** Where a phone's page ends: the app is for a computer, so the page goes there. `file` is for a computer whose window is as narrow. */
export function PhoneEnd({ file }: { file: ReactNode }) {
  const t = useTranslations('overview.phone.end');
  const tPhone = useTranslations('overview.phone');
  return (
    <section aria-labelledby="overview-phone-end" data-testid="overview-phone-end" className={styles.end}>
      <h2 id="overview-phone-end">{t('title')}</h2>
      <p>{t('systems')}</p>
      <div data-for="handheld">
        <ShareLink testId="overview-phone-send" label={tPhone('send')} />
      </div>
      <div data-for="computer">{file}</div>
      <p>{t('note')}</p>
    </section>
  );
}
