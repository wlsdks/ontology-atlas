import type { CSSProperties } from 'react';
import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { AppPicture } from '../app-picture/AppPicture';
import styles from './overview.module.css';
import { pictureSize } from '../app-picture/pictures';
import { HEADING_CLASS } from './text-class';

const TITLE_ID = 'overview-around-title';

const SHOWN = [
  { name: 'moru', picture: 'moru' },
  { name: 'projects', picture: 'projects' },
] as const;

/** The row is as tall as its tallest picture, and each picture takes the share of the row it is wide. */
const ROW = { '--row': `${Math.max(...SHOWN.map(({ picture }) => pictureSize(picture).height))}px` } as CSSProperties;
const share = (width: number) => ({ '--share': width }) as CSSProperties;

/** What the app has outside its rail: two shown, two told in words. */
export function AroundSection() {
  const t = useTranslations('overview.around');
  return (
    <section aria-labelledby={TITLE_ID} data-testid="overview-around" className={cn(styles.part, styles.around)}>
      <div className={styles.told}>
        <h2 id={TITLE_ID} className={HEADING_CLASS}>
          {t('head')}
        </h2>
      </div>
      <ul style={ROW}>
        {SHOWN.map(({ name, picture }) => (
          <li key={name} style={share(pictureSize(picture).width)}>
            <h3>{t(`${name}.name`)}</h3>
            <p>{t(`${name}.line`)}</p>
            <AppPicture wide={picture} alt={t(`${name}.alt`)} className={styles.framed} />
          </li>
        ))}
        <li className={styles.words}>
          <div>
            <h3>
              {t('menuBar.name')}
              <small>{t('menuBar.only')}</small>
            </h3>
            <p>{t('menuBar.line')}</p>
          </div>
          <div>
            <h3>{t('search.name')}</h3>
            <p>{t('search.line')}</p>
          </div>
        </li>
      </ul>
    </section>
  );
}
