import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { PAGE_COLUMN, PAGE_GUTTER } from '@/shared/lib/public-pages/gateway-frame';
import { DownloadActions, type DownloadChoiceProps } from './release/DownloadActions';

/** The page's end: the download once more, and the one sentence for a reader whose work is not code. */
export function ClosingSection(download: DownloadChoiceProps) {
  const t = useTranslations('download.closing');
  return (
    <section
      data-testid="gateway-closing"
      aria-labelledby="gateway-closing-title"
      className={cn(PAGE_GUTTER, 'overview-section w-full')}
    >
      <div className={cn(PAGE_COLUMN, 'min-w-0')}>
        <h2 id="gateway-closing-title" className="overview-heading break-keep">
          {t('title')}
        </h2>
        <p className="mt-3.5 mb-6 break-keep [text-wrap:pretty] text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">
          {t('organization')}
        </p>
        <DownloadActions scope="closing" {...download} />
      </div>
    </section>
  );
}
