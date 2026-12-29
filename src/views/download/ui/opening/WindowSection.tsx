import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { AppPicture } from '../app-picture/AppPicture';
import styles from './opening.module.css';

const TITLE_ID = 'download-shown-title';

/** The app's own window under an opening that is a drawn scene. Under the window opening it would only repeat it. */
export function WindowSection() {
  const t = useTranslations('download');
  const tWindow = useTranslations('overview.first');
  return (
    <section aria-labelledby={TITLE_ID} data-testid="download-shown" className={cn(styles.besideWindow, 'pt-24 text-center')}>
      <h2 id={TITLE_ID} className="px-6 text-site-heading leading-site-heading font-[var(--font-weight-signature)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)] [text-wrap:balance]">
        {t('files.opening.shown.title')}
      </h2>
      <p className="mx-auto mt-4 max-w-[37.5rem] break-keep px-6 text-title leading-title text-[color:var(--color-text-secondary)] [text-wrap:balance]">{t('files.opening.shown.lead')}</p>
      <div className={styles.window}>
        <AppPicture wide="work" alt={tWindow('windowAlt')} />
      </div>
      <p className="mt-4 px-6 text-body leading-body text-[color:var(--color-text-tertiary)]">{t('openings.window.legend')}</p>
    </section>
  );
}
