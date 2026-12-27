import { useTranslations } from 'use-intl';
import { DownloadActions, type DownloadChoiceProps } from './release/DownloadActions';

/** The page's end: the download once more. */
export function ClosingSection(download: DownloadChoiceProps) {
  const t = useTranslations('download.closing');
  return (
    <section data-testid="gateway-closing" aria-labelledby="gateway-closing-title" className="overview-task">
      <h2 id="gateway-closing-title" className="overview-heading">
        {t('title')}
      </h2>
      <DownloadActions scope="closing" className="overview-closing-download mt-5" {...download} />
    </section>
  );
}
