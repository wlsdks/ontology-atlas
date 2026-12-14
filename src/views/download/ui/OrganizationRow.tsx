import { useLocale, useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { PAGE_COLUMN, PAGE_GUTTER } from '@/shared/lib/public-pages/gateway-frame';
import { ORGANIZATION_PICTURE, organizationPictureSrc } from '../model/gateway-screens';

/**
 * The organization folder, for a forward deployed engineer: one panel, a door for a different
 * person, its title, body and the picture's caption beside a real crop of the Organization Map that
 * runs out of the panel's bottom right corner, drawn at 0.8 of its size, the least at which the
 * panel's quotes stay readable. A phone reads the row as text, without the
 * caption of a picture it does not show.
 */
export function OrganizationRow() {
  const t = useTranslations('download.doors.fde');
  const locale = useLocale();
  return (
    <section
      id="organization"
      data-testid="gateway-organization"
      aria-labelledby="gateway-organization-title"
      className={cn(PAGE_GUTTER, 'overview-section w-full scroll-mt-24')}
    >
      <div
        className={cn(
          PAGE_COLUMN,
          'overview-window-edge grid min-w-0 overflow-hidden rounded-[var(--radius-panel)] border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)]',
          'lg:grid-cols-[minmax(0,1fr)_31.5rem]',
        )}
      >
        <div className="flex min-w-0 flex-col p-6 md:p-10">
          <h2
            id="gateway-organization-title"
            className="break-keep [text-wrap:balance] text-display leading-display font-[var(--font-weight-strong)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]"
          >
            {t('title')}
          </h2>
          <p className="mt-4 max-w-[var(--measure-prose)] break-keep [text-wrap:pretty] text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">
            {t('body')}
          </p>
          <p
            id="gateway-organization-caption"
            className="mt-6 max-w-[var(--measure-prose)] break-keep text-label lg:mt-auto lg:pt-6 leading-label text-[color:var(--color-text-tertiary)] max-md:hidden"
          >
            {t('caption')}
          </p>
        </div>
        <figure
          data-testid="gateway-organization-figure"
          aria-describedby="gateway-organization-caption"
          className="min-w-0 self-end max-md:hidden md:pl-10 lg:pl-0 lg:pt-10"
        >
          <div className="overflow-hidden rounded-tl-[var(--radius-panel)] border-l border-t border-[color:var(--color-border-soft)] bg-[color:var(--color-map-ground)]">
            <img
              src={organizationPictureSrc(locale)}
              width={ORGANIZATION_PICTURE.width}
              height={ORGANIZATION_PICTURE.height}
              alt={t('alt')}
              loading="lazy"
              decoding="async"
              className="block aspect-[630/489] h-auto w-full break-keep text-body leading-body text-[color:var(--color-text-tertiary)]"
            />
          </div>
        </figure>
      </div>
    </section>
  );
}
