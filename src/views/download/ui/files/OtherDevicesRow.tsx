import { useTranslations } from 'use-intl';
import { wayInLinks } from './way-in-links';
import { ROW_CLASS, ROW_NAME_CLASS } from './PlatformRow';

const TITLE_ID = 'download-row-other-name';

/** The last row: the computers with no file, and the two ways in that need none. Linux has its own row here, so this row never names it. */
export function OtherDevicesRow() {
  const t = useTranslations('download.files');
  return (
    <section aria-labelledby={TITLE_ID} data-testid="download-row-other" className={ROW_CLASS}>
      <h3 id={TITLE_ID} className={ROW_NAME_CLASS}>
        {t('otherDevicesTitle')}
      </h3>
      <p className="min-w-0 max-w-[var(--measure-prose)] lg:col-span-2 break-keep text-body-lg leading-body-lg text-[color:var(--color-text-secondary)] [text-wrap:pretty]">
        {t.rich('otherDevices', wayInLinks('download-other'))}
      </p>
    </section>
  );
}
