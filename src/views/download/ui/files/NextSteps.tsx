import { useLocale, useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { pictureFile } from '../../lib/play/pictures';
import type { SitePlatform } from '../../lib/release/release-files';
import look from '../look.module.css';
import styles from './next-steps.module.css';
import { BODY_CLASS, HEADING_CLASS, ITEM_TITLE_CLASS } from './text-class';

const TITLE_ID = 'download-next-title';

/**
 * What a person does once the file is here, up to the first task; the first step is their system's, and on
 * a phone the link they sent. The app is shown where the last step ends: the task is written and Start waits.
 */
export function NextSteps({ platform }: { platform: SitePlatform | 'handheld' }) {
  const t = useTranslations('download.files.next');
  const locale = useLocale();
  return (
    <section aria-labelledby={TITLE_ID} data-testid="download-next" className={styles.next}>
      <h2 id={TITLE_ID} className={HEADING_CLASS}>
        {platform === 'handheld' ? t('handheld.heading') : t('title')}
      </h2>
      <ol className={styles.steps}>
        {([platform, 'folder', 'task'] as const).map((step, index) => (
          <li key={step}>
            <span aria-hidden className={cn(ITEM_TITLE_CLASS, 'tabular-nums text-[color:var(--color-text-tertiary)]')}>
              {index + 1}
            </span>
            <h3 className={cn(ITEM_TITLE_CLASS, '[text-wrap:balance]')}>{t(`${step}.title`)}</h3>
            <p className={BODY_CLASS}>{t(`${step}.text`)}</p>
          </li>
        ))}
      </ol>
      <div data-testid="download-next-picture" className={cn(look.window, styles.shown)}>
        <img src={pictureFile('phone-start', locale)} width={1074} height={1344} alt={t('pictureAlt')} loading="lazy" decoding="async" />
      </div>
    </section>
  );
}
