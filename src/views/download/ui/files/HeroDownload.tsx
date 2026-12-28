import { Download } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { buttonVariants } from '@/shared/ui';
import { useHydrated } from '@/shared/lib/render-timing/use-hydrated';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { RELEASE_MIN_MACOS, RELEASE_MIN_WINDOWS } from '../../lib/release/release-facts';
import { filesFor, type ReleaseFiles, type SitePlatform } from '../../lib/release/release-files';
import { formatAssetSize } from '../../lib/release/release-state';
import styles from '../opening/opening.module.css';
import { NOTE_CLASS } from './text-class';
import { INLINE_LINK_CLASS, SENTENCE_LINKS } from './way-in-links';

const BIG_BUTTON = cn(buttonVariants({ variant: 'primary', size: 'lg' }), 'touch-hit-expand h-auto min-h-11.5 max-w-full py-2');

export interface HeroDownloadProps {
  release: ReleaseFiles;
  thisComputer: SitePlatform | null;
  /** Why this device gets no file of its own, when it gets none. */
  noFile: 'handheld' | 'linuxArm' | 'unknown' | null;
}

/**
 * The first screen's one press: the visitor's own file, and beside it the way to every other one.
 * What a person must know before the press stands under it. On Linux a browser names no
 * distribution, so the press leads to the three files instead of guessing one.
 */
export function HeroDownload({ release, thisComputer, noFile }: HeroDownloadProps) {
  const t = useTranslations('download.files');
  const [file] = thisComputer ? filesFor(release, thisComputer) : [];
  const guessed = useHydrated() ? undefined : styles.servedForMac;
  return (
    <>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-3">
        {noFile ? (
          <p data-testid="download-no-file" className="max-w-[var(--measure-prose)] text-title leading-title font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] [text-wrap:balance]">
            {t(noFile)}
          </p>
        ) : null}
        {file && file.platform === 'linux' ? (
          <a href="#linux" data-testid="download-hero-file" className={BIG_BUTTON}>
            <Download size={ICON_SIZE.lg} aria-hidden />
            {t('linux.choose')}
          </a>
        ) : null}
        {file && file.platform !== 'linux' ? (
          <a href={file.downloadUrl} data-testid="download-hero-file" aria-describedby="download-needs" className={cn(BIG_BUTTON, guessed)}>
            <Download size={ICON_SIZE.lg} aria-hidden />
            {t(`${file.platform}.get`)}
            <span className="ml-1 text-body leading-body font-normal tabular-nums">{formatAssetSize(file.sizeBytes)}</span>
          </a>
        ) : null}
        <a href="#files" data-testid="download-hero-others" className={cn(INLINE_LINK_CLASS, 'text-body-lg leading-body-lg text-[color:var(--color-text-secondary)] decoration-[color:var(--color-border-strong)]')}>
          {t('otherFiles')}
        </a>
      </div>
      <p id="download-needs" className={cn(NOTE_CLASS, 'mx-auto mt-3 max-w-[46rem] [text-wrap:balance]')}>
        {release.published ? t('free') : t.rich('missingEarlier', SENTENCE_LINKS)}
        {file ? <span className={cn('block', guessed)}>{t(`needs.${file.platform}`, { min: file.platform === 'windows' ? RELEASE_MIN_WINDOWS : RELEASE_MIN_MACOS })}</span> : null}
      </p>
    </>
  );
}
