import { OwnFile, type OwnFileProps } from './OwnFile';
import { Terms } from './Terms';

const NEEDS_ID = 'download-needs';

/** The first screen's one press, and under it what a person must know before pressing. */
export function HeroDownload({ release, thisComputer, noFile }: Pick<OwnFileProps, 'release' | 'thisComputer' | 'noFile'>) {
  return (
    <>
      <div className="mt-6">
        <OwnFile release={release} thisComputer={thisComputer} noFile={noFile} testId="download-hero" needsId={NEEDS_ID} onFilesPage />
      </div>
      <Terms id={NEEDS_ID} release={release} thisComputer={thisComputer} />
    </>
  );
}
