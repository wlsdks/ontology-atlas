import { useLocale, useTranslations } from 'use-intl';
import { AppPicture } from './AppPicture';
import styles from './app-picture.module.css';
import { pictureFile, pictureSize } from './pictures';

/**
 * The app's Work window with one task that ends once before the reader's eyes. A phone, where its words
 * would be too small, gets two cuts of it instead: the list of tasks, and what the finished one reports.
 */
export function WorkWindow({ first, testId }: { first?: boolean; testId: string }) {
  const t = useTranslations('overview.first');
  const locale = useLocale();
  return (
    <>
      <div data-testid={testId} className="relative">
        <AppPicture first={first} wide="work" phone="work-list" alt={t('windowAlt')} />
        {/* The task still running, which gives way to the finished one once. */}
        <img src={pictureFile('work-was', locale)} {...pictureSize('work-was')} alt="" loading="lazy" className={styles.was} />
      </div>
      <AppPicture phone="work-says" alt={t('reportAlt')} className={styles.said} />
    </>
  );
}
