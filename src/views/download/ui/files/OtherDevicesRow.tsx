import { useTranslations } from 'use-intl';
import { linuxArgument, wayInLinks } from '../release/OtherComputers';
import { ROW_CLASS } from './PlatformRow';

const TITLE_ID = 'download-row-other-name';

/** The last row: the computers with no file, and the two ways in that need none. Linux is named only while it has no file. */
export function OtherDevicesRow({ linuxShipped }: { linuxShipped: boolean }) {
  const t = useTranslations('download.files');
  return (
    <section aria-labelledby={TITLE_ID} data-testid="download-row-other" className={ROW_CLASS}>
      <h2 id={TITLE_ID} className="pt-0.5 text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
        {t('otherDevicesTitle')}
      </h2>
      <p className="min-w-0 break-keep text-body-lg leading-body-lg text-[color:var(--color-text-secondary)] [text-wrap:pretty]">
        {t.rich('otherDevices', { linux: linuxArgument(linuxShipped), ...wayInLinks('download-other') })}
      </p>
    </section>
  );
}
