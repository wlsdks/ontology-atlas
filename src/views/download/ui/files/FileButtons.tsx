import type { ReactNode } from 'react';
import { Download } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { buttonVariants } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { RELEASE_MIN_MACOS, RELEASE_MIN_WINDOWS } from '../../lib/release/release-facts';
import { filesFor, PLATFORM_NAME, type ReleaseFile, type ReleaseFiles, type SitePlatform } from '../../lib/release/release-files';
import { formatAssetSize } from '../../lib/release/release-state';
import { ITEM_TITLE_CLASS, NOTE_CLASS } from './text-class';
import { SENTENCE_LINKS } from './way-in-links';

/** Names of kinds of file and of systems, the same in every language. */
const FILE_NAME = { dmg: '.dmg', exe: '.exe', deb: '.deb', rpm: '.rpm', appimage: 'AppImage' } as const satisfies Record<ReleaseFile['format'], string>;
/** The AppImage is for the distributions with no package here. */
const DISTRIBUTIONS: Partial<Record<ReleaseFile['format'], string>> = { deb: 'Ubuntu, Debian', rpm: 'Fedora' };
const SYSTEMS: readonly SitePlatform[] = ['mac', 'windows', 'linux'];

/**
 * Every file of the release as a button under its system's name, in one order whatever the
 * visitor's computer; only the fill follows it, because the first screen already holds their own.
 * What a person must know before the press stands under the buttons.
 */
export function FileButtons({ release, thisComputer }: { release: ReleaseFiles; thisComputer: SitePlatform | null }) {
  const t = useTranslations('download.files');
  const name: Record<SitePlatform, string> = { mac: 'Apple Silicon Mac', windows: t('windows.name'), linux: 'Linux x64' };
  const note: Record<SitePlatform, string> = {
    mac: t('mac.note', { min: RELEASE_MIN_MACOS }),
    windows: t('windows.note', { min: RELEASE_MIN_WINDOWS }),
    linux: t('linux.note'),
  };
  return (
    <ul aria-label={t('title')} data-testid="download-files" className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-x-12 gap-y-10 max-lg:gap-x-7">
      {SYSTEMS.map((platform) => {
        const files = filesFor(release, platform);
        const own = thisComputer === platform;
        return (
          <li key={platform} id={platform} data-testid={`download-cell-${platform}`} data-this-computer={own || undefined} className="@container min-w-0 scroll-mt-28">
            <h3 className={ITEM_TITLE_CLASS}>{name[platform]}</h3>
            {files.length > 0 ? (
              <ul className="mt-4 grid gap-2">
                {files.map((file) => (
                  <li key={file.fileName} className="min-w-0">
                    <FileButton file={file} filled={own}>
                      {file.platform === 'linux' ? (DISTRIBUTIONS[file.format] ?? t('linux.otherDistros')) : null}
                    </FileButton>
                  </li>
                ))}
              </ul>
            ) : (
              <p
                data-testid={`download-missing-${platform}`}
                className="mt-4 flex min-h-11 items-center rounded-chip bg-[color:var(--color-overlay-1)] px-4 text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]"
              >
                {t('missing', { platform: PLATFORM_NAME[platform] })}
              </p>
            )}
            <p id={noteId(platform)} className={cn(NOTE_CLASS, 'mt-4')}>
              {files.length > 0 ? note[platform] : t.rich('missingEarlier', SENTENCE_LINKS)}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

/** What to know before the press, which each of the system's buttons is described by. */
const noteId = (platform: SitePlatform) => `download-note-${platform}`;

function FileButton({ file, filled, children }: { file: ReleaseFile; filled: boolean; children: ReactNode }) {
  const quiet = cn('font-normal', !filled && 'text-[color:var(--color-text-tertiary)]');
  return (
    <a
      href={file.downloadUrl}
      aria-describedby={noteId(file.platform)}
      data-testid={`download-file-${file.format}`}
      className={cn(buttonVariants({ variant: filled ? 'primary' : 'outline', size: 'lg' }), 'h-auto min-h-11 w-full justify-start whitespace-normal px-4 py-2 text-left')}
    >
      <Download size={ICON_SIZE.lg} aria-hidden className="shrink-0" />
      <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3">
        <span>{FILE_NAME[file.format]}</span>
        {/* In a narrow column every file says whom it is for on a line of its own, so that they stay of one height. */}
        {children ? <span className={cn(quiet, 'order-last basis-full text-body leading-body @min-[18rem]:order-none @min-[18rem]:mr-auto @min-[18rem]:-ml-1 @min-[18rem]:basis-auto')}>{children}</span> : null}
        <span className={cn(quiet, 'shrink-0 whitespace-nowrap text-body leading-body tabular-nums')}>{formatAssetSize(file.sizeBytes)}</span>
      </span>
    </a>
  );
}
