import { Download } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { buttonVariants } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { filesFor, type ReleaseFiles, type SitePlatform } from '../../lib/release/release-files';
import type { NoFileReason } from '../../lib/release/visitor-platform';
import { formatAssetSize } from '../../lib/release/release-state';
import { useServedForMac } from './served-for-mac';
import { INLINE_LINK_CLASS } from './way-in-links';

const BIG_BUTTON = cn(buttonVariants({ variant: 'primary', size: 'lg' }), 'touch-hit-expand h-auto min-h-11.5 max-w-full py-2');

export interface OwnFileProps {
  release: ReleaseFiles;
  thisComputer: SitePlatform | null;
  /** Why this device gets no file of its own, when it gets none. */
  noFile: NoFileReason | null;
  /** Names the two links for the tests: `<testId>-file` and `<testId>-others`. */
  testId: string;
  /** The element that says what the file needs, for a screen reader. */
  needsId?: string;
  /** The files stand on this very page, which also says how large they are. */
  onFilesPage?: boolean;
}

/**
 * The one press: the visitor's own file, and beside it the way to every other one. On Linux a browser
 * names no distribution, so the press leads to the three files instead of guessing one.
 */
export function OwnFile({ release, thisComputer, noFile, testId, needsId, onFilesPage = false }: OwnFileProps) {
  const t = useTranslations('download.files');
  const [file] = thisComputer ? filesFor(release, thisComputer) : [];
  const guessed = useServedForMac();
  const others = cn(INLINE_LINK_CLASS, 'text-body-lg leading-body-lg text-[color:var(--color-text-secondary)] decoration-[color:var(--color-border-strong)]');
  const chooseLinux = (
    <>
      <Download size={ICON_SIZE.lg} aria-hidden className="shrink-0" />
      {t('linux.choose')}
    </>
  );
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-3">
      {noFile ? (
        <p data-testid={`${testId}-none`} className="max-w-[var(--measure-prose)] text-title leading-title font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] [text-wrap:balance]">
          {t(noFile)}
        </p>
      ) : null}
      {file?.platform === 'linux' && onFilesPage ? (
        <a href="#linux" data-testid={`${testId}-file`} className={BIG_BUTTON}>
          {chooseLinux}
        </a>
      ) : null}
      {file?.platform === 'linux' && !onFilesPage ? (
        <Link to="/$locale/download/" hash="linux" data-testid={`${testId}-file`} className={BIG_BUTTON}>
          {chooseLinux}
        </Link>
      ) : null}
      {file && file.platform !== 'linux' ? (
        <a href={file.downloadUrl} data-testid={`${testId}-file`} aria-describedby={needsId} className={cn(BIG_BUTTON, guessed)}>
          <Download size={ICON_SIZE.lg} aria-hidden className="shrink-0" />
          {t(`${file.platform}.get`)}
          {onFilesPage ? <span className="ml-1 text-body leading-body font-normal tabular-nums">{formatAssetSize(file.sizeBytes)}</span> : null}
        </a>
      ) : null}
      {onFilesPage ? (
        <a href="#files" data-testid={`${testId}-others`} className={others}>
          {t('otherFiles')}
        </a>
      ) : (
        <Link to="/$locale/download/" hash="files" data-testid={`${testId}-others`} className={others}>
          {t('otherFiles')}
        </Link>
      )}
    </div>
  );
}
