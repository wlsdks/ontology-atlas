import { useLocale, useTranslations } from 'use-intl';
import { Link } from '@/shared/ui/routing/link';
import { pictureFile } from '../../lib/play/pictures';
import look from '../look.module.css';
import styles from './first-screen.module.css';
import { OwnFile, type OwnFileProps } from './OwnFile';
import { Terms } from './Terms';

const TITLE_ID = 'download-claim';
const NEEDS_ID = 'download-needs';

/** What Atlas is, the visitor's own file with what a person must know before pressing, and one window of the app that stands still. */
export function FirstScreen(download: Pick<OwnFileProps, 'release' | 'thisComputer' | 'noFile'>) {
  const t = useTranslations('download');
  const locale = useLocale();
  return (
    <section aria-labelledby={TITLE_ID} data-testid="download-first" className={styles.first}>
      <div aria-hidden className={look.room} />
      <div className={styles.head}>
        <div>
          <h1 id={TITLE_ID}>{t('window.title')}</h1>
          <p className={styles.lead}>{t('files.lead')}</p>
        </div>
        <OwnFile {...download} testId="download-hero" needsId={NEEDS_ID} />
      </div>
      <Terms id={NEEDS_ID} release={download.release} thisComputer={download.thisComputer} />
      <figure>
        <div role="img" aria-label={t('window.alt')} data-testid="download-window" className={styles.window}>
          <div className={styles.whole}>
            <img src={pictureFile('wide-report', locale)} width={1488} height={800} alt="" fetchPriority="high" />
          </div>
          <img src={pictureFile('report', locale)} alt="" className={styles.report} />
        </div>
        <figcaption>
          <span>{t('window.legend')}</span>
          <Link to="/$locale/overview/" hash="step-3" className={look.quietLink}>
            {t('window.try')}
          </Link>
        </figcaption>
      </figure>
    </section>
  );
}
