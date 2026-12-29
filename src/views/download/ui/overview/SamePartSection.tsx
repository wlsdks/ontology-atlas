import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { AppPicture } from '../app-picture/AppPicture';
import styles from './overview.module.css';
import { PlaceLabel } from './PlaceLabel';
import { CLAIM_CLASS } from './text-class';

const TITLE_ID = 'overview-same-part-title';

/** The one large moment: two real tasks, and between them the part of the map both changed. */
export function SamePartSection() {
  const t = useTranslations('overview.same');
  return (
    <section id="same-part" aria-labelledby={TITLE_ID} data-testid="overview-same-part" className={cn(styles.part, styles.far)}>
      <div className={cn(styles.told, styles.loud)}>
        <PlaceLabel id="map" />
        <h2 id={TITLE_ID} className={CLAIM_CLASS}>
          <span className="block">{t('head1')}</span> <span className="block">{t('head2')}</span>
        </h2>
        <p className={styles.line}>{t('line')}</p>
      </div>
      <div className={styles.meet}>
        <div className={styles.task}>
          <AppPicture bare wide="one-row" alt={t('oneRowAlt')} />
          <AppPicture wide="one" alt={t('oneAlt')} />
        </div>
        <div className={cn(styles.task, styles.second)}>
          <AppPicture bare wide="two-row" alt={t('twoRowAlt')} />
          <AppPicture wide="two" alt={t('twoAlt')} />
        </div>
        <AppPicture wide="map" phone="map-s" alt={t('mapAlt')} className={styles.where} />
      </div>
    </section>
  );
}
