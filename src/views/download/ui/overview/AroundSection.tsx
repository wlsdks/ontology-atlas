import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { AppPicture } from '../app-picture/AppPicture';
import styles from './overview.module.css';
import type { PictureName } from '../app-picture/pictures';
import { HEADING_CLASS } from './text-class';

const TITLE_ID = 'overview-around-title';

/**
 * The menu bar's panel is drawn by macOS, so only the installed app can be photographed with it. A
 * `picture` here and an `alt` in the messages are all it takes to show one.
 */
const OUTSIDE = [
  { name: 'moru', picture: 'moru' },
  { name: 'projects', picture: 'projects' },
  { name: 'menuBar', picture: 'menuBar', only: 'Mac' },
  { name: 'search' },
] as const satisfies readonly { name: string; picture?: PictureName; only?: 'Mac' }[];

/** What the app has outside its rail. */
export function AroundSection() {
  const t = useTranslations('overview.around');
  return (
    <section aria-labelledby={TITLE_ID} data-testid="overview-around" className={cn(styles.part, styles.around)}>
      <div className={styles.told}>
        <h2 id={TITLE_ID} className={HEADING_CLASS}>
          {t('head')}
        </h2>
      </div>
      <ul>
        {OUTSIDE.map((item) => (
          <li key={item.name}>
            <h3>
              {t(`${item.name}.name`)}
              {'only' in item ? <small>{item.only}</small> : null}
            </h3>
            <p>{t(`${item.name}.line`)}</p>
            {'picture' in item ? <AppPicture wide={item.picture} alt={t(`${item.name}.alt`)} /> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
