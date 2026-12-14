import { useLocale, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { PAGE_COLUMN, PAGE_GUTTER } from '@/shared/lib/public-pages/gateway-frame';

import { STORE_PICTURES, storePictureSrc } from '../../model/gateway-screens';

const { concept: CONCEPT } = STORE_PICTURES;

/** What pressing a marked feature shows, in the app's own panel at its own size. */
export function OpenFeature() {
  const t = useTranslations('download.open');
  const locale = useLocale();
  return (
    <section id="open" data-testid="gateway-open" aria-labelledby="gateway-open-title" className={cn(PAGE_GUTTER, 'overview-section w-full scroll-mt-24')}>
      <div className={cn(PAGE_COLUMN, 'grid min-w-0 items-center gap-x-12 gap-y-6 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]')}>
        <div className="min-w-0">
          <h2 id="gateway-open-title" className="overview-heading break-keep">{t('title')}</h2>
          <p className="mt-3.5 break-keep [text-wrap:pretty] text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{t('body')}</p>
          <p className="mt-3 break-keep [text-wrap:pretty] text-label leading-label text-[color:var(--color-text-tertiary)]">{t('lines')}</p>
        </div>
        <div className="overview-store-concept min-w-0 overflow-hidden rounded-[var(--radius-panel)] border border-[color:var(--color-border-soft)] bg-[color:var(--color-map-ground)]">
          <img
            data-testid="gateway-open-picture"
            src={storePictureSrc('concept', locale)}
            width={CONCEPT.width}
            height={CONCEPT.height}
            alt={t('alt')}
            loading="lazy"
            decoding="async"
            className="break-keep text-body leading-body text-[color:var(--color-text-tertiary)]"
          />
        </div>
      </div>
    </section>
  );
}
