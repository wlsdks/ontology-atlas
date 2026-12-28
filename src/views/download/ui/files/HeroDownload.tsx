import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { oldestSystem } from '../../lib/release/release-facts';
import { filesFor } from '../../lib/release/release-files';
import { OwnFile, type OwnFileProps } from './OwnFile';
import { useServedForMac } from './served-for-mac';
import { NOTE_CLASS } from './text-class';
import { SENTENCE_LINKS } from './way-in-links';

const NEEDS_ID = 'download-needs';

/** The first screen's one press, and under it what a person must know before pressing. */
export function HeroDownload({ release, thisComputer, noFile }: Pick<OwnFileProps, 'release' | 'thisComputer' | 'noFile'>) {
  const t = useTranslations('download.files');
  const [file] = thisComputer ? filesFor(release, thisComputer) : [];
  const guessed = useServedForMac();
  return (
    <>
      <div className="mt-6">
        <OwnFile release={release} thisComputer={thisComputer} noFile={noFile} testId="download-hero" needsId={NEEDS_ID} onFilesPage />
      </div>
      <p id={NEEDS_ID} className={cn(NOTE_CLASS, 'mx-auto mt-3 max-w-[56rem] [text-wrap:balance]')}>
        {release.published ? t('free') : t.rich('missingEarlier', SENTENCE_LINKS)}
        {file ? <span className={cn('block', guessed)}>{t(`needs.${file.platform}`, { min: oldestSystem(file.platform) })}</span> : null}
      </p>
    </>
  );
}
