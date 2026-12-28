import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { RELEASE_MIN_MACOS } from '../../lib/release/release-facts';
import { filesFor, type ReleaseFiles, type SitePlatform } from '../../lib/release/release-files';
import { OwnFile } from './OwnFile';
import { NOTE_CLASS } from './text-class';
import { SENTENCE_LINKS } from './way-in-links';

const NEEDS_ID = 'download-needs';

/** The first screen's one press, and under it what a person must know before pressing. */
export function HeroDownload({ release, thisComputer, noFile }: { release: ReleaseFiles; thisComputer: SitePlatform | null; noFile: 'handheld' | 'linuxArm' | null }) {
  const t = useTranslations('download.files');
  const [file] = thisComputer ? filesFor(release, thisComputer) : [];
  return (
    <>
      <div className="mt-6">
        <OwnFile release={release} thisComputer={thisComputer} noFile={noFile} testId="download-hero" needsId={NEEDS_ID} onFilesPage />
      </div>
      <p id={NEEDS_ID} className={cn(NOTE_CLASS, 'mx-auto mt-3 max-w-[38.75rem] [text-wrap:balance]')}>
        {release.published ? t('free') : t.rich('missingEarlier', SENTENCE_LINKS)}
        {file ? <span className="block">{t(`needs.${file.platform}`, { min: RELEASE_MIN_MACOS })}</span> : null}
      </p>
    </>
  );
}
