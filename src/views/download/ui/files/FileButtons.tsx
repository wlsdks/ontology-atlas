import type { ReactNode } from 'react';
import { Download } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { buttonVariants } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { RELEASE_MIN_MACOS, RELEASE_MIN_WINDOWS } from '../../lib/release/release-facts';
import { filesFor, PLATFORM_NAME, type ReleaseFile, type ReleaseFiles, type SitePlatform } from '../../lib/release/release-files';
import { formatAssetSize } from '../../lib/release/release-state';
import { NOTE_CLASS } from './text-class';
import { SENTENCE_LINKS } from './way-in-links';

/** Product names, the same in every language. The AppImage is for the distributions with no package here. */
const LINUX_FILES = {
  deb: { name: '.deb', distros: 'Ubuntu, Debian' },
  rpm: { name: '.rpm', distros: 'Fedora' },
  appimage: { name: 'AppImage', distros: null },
} as const;
const MAC_NAME = 'Apple Silicon Mac';

/** A button that is not the visitor's own: raised, and the pointer's wash lies on that ground instead of replacing it. */
const OUTLINE_CLASS =
  'border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] hover:bg-[color:var(--color-elevated)] hover:bg-[image:linear-gradient(var(--color-overlay-2),var(--color-overlay-2))]';

/**
 * Every file of the release as a button, in one order whatever the visitor's computer; only the fill
 * and the filled label follow it. What a person must know before the press stands under its button.
 */
export function FileButtons({ release, thisComputer }: { release: ReleaseFiles; thisComputer: SitePlatform | null }) {
  const t = useTranslations('download.files');
  const linuxFiles = filesFor(release, 'linux');
  const single = (platform: 'mac' | 'windows', name: string) => {
    const file = filesFor(release, platform)[0];
    if (!file) return null;
    const own = thisComputer === platform;
    return <FileButton file={file} filled={own}>{own ? t(`${platform}.get`) : name}</FileButton>;
  };

  return (
    <ul aria-label={t('title')} data-testid="download-files" className="grid min-w-0 gap-4 md:grid-cols-2 xl:grid-cols-[minmax(0,424fr)_minmax(0,356fr)_minmax(0,564fr)]">
      <FileCell platform="mac" thisComputer={thisComputer} note={t('mac.note', { min: RELEASE_MIN_MACOS })}>
        {single('mac', MAC_NAME)}
      </FileCell>
      <FileCell platform="windows" thisComputer={thisComputer} note={t('windows.note', { min: RELEASE_MIN_WINDOWS })}>
        {single('windows', t('windows.name'))}
      </FileCell>
      <FileCell
        platform="linux"
        thisComputer={thisComputer}
        note={thisComputer === 'linux' ? `${t('linux.pick')} ${t('linux.note')}` : t('linux.note')}
        className="md:col-span-2 xl:col-span-1"
      >
        {linuxFiles.length > 0 ? <LinuxFiles files={linuxFiles} filled={thisComputer === 'linux'} /> : null}
      </FileCell>
    </ul>
  );
}

/** What to know before the press, which each of the system's buttons is described by. */
const noteId = (platform: SitePlatform) => `download-note-${platform}`;

/** One system's files with their note, or the fact that this release has none for it. */
function FileCell({
  platform,
  thisComputer,
  note,
  className,
  children,
}: {
  platform: SitePlatform;
  thisComputer: SitePlatform | null;
  note: string;
  className?: string;
  children: ReactNode;
}) {
  const t = useTranslations('download.files');
  const own = thisComputer === platform;
  return (
    <li id={platform} data-testid={`download-cell-${platform}`} data-this-computer={own || undefined} className={cn('min-w-0 scroll-mt-28', className)}>
      {children ?? (
        <p
          data-testid={`download-missing-${platform}`}
          className={cn(
            'flex min-h-11 items-center rounded-chip bg-[color:var(--color-overlay-1)] px-4 text-body-lg leading-body-lg',
            own ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-tertiary)]',
          )}
        >
          {t('missing', { platform: PLATFORM_NAME[platform] })}
        </p>
      )}
      <p id={noteId(platform)} className={cn(NOTE_CLASS, 'mt-2')}>{children ? note : t.rich('missingEarlier', SENTENCE_LINKS)}</p>
    </li>
  );
}

function FileButton({ file, filled, children }: { file: ReleaseFile; filled: boolean; children: ReactNode }) {
  return (
    <a
      href={file.downloadUrl}
      aria-describedby={noteId(file.platform)}
      data-testid={`download-file-${file.format}`}
      className={cn(buttonVariants({ variant: filled ? 'primary' : 'outline', size: 'lg' }), 'h-auto min-h-11 w-full justify-start whitespace-normal px-4 py-2 text-left', !filled && OUTLINE_CLASS)}
    >
      <Download size={ICON_SIZE.lg} aria-hidden className="shrink-0" />
      <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3">
        <span className="min-w-0">{children}</span>
        <FileSize file={file} filled={filled} className="whitespace-nowrap text-body" />
      </span>
    </a>
  );
}

function FileSize({ file, filled, className }: { file: ReleaseFile; filled: boolean; className: string }) {
  return (
    <span className={cn('shrink-0 leading-body font-normal tabular-nums', !filled && 'text-[color:var(--color-text-tertiary)]', className)}>{formatAssetSize(file.sizeBytes)}</span>
  );
}

/** Three files joined in one box: a user agent names no distribution, so on Linux all three are filled. */
function LinuxFiles({ files, filled }: { files: readonly ReleaseFile[]; filled: boolean }) {
  const t = useTranslations('download.files');
  return (
    <div className="flex min-w-0 items-center gap-4">
      <p className="shrink-0 text-body-lg leading-body font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">
        {PLATFORM_NAME.linux}
        <span className="block text-label leading-label font-normal text-[color:var(--color-text-tertiary)]">x64</span>
      </p>
      <ul className="flex min-w-0 flex-1">
        {files.map((file) => {
          const { name, distros } = LINUX_FILES[file.format as keyof typeof LINUX_FILES];
          return (
            <li key={file.fileName} className="group/file min-w-0 flex-1 not-first:-ml-px">
              <a
                href={file.downloadUrl}
                aria-describedby={noteId(file.platform)}
                data-testid={`download-file-${file.format}`}
                className={cn(
                  buttonVariants({ variant: filled ? 'primary' : 'outline', size: 'lg' }),
                  'relative h-full min-h-11 w-full flex-col items-start gap-0 whitespace-normal rounded-none px-2.5 text-left leading-body [overflow-wrap:anywhere] hover:z-1 focus-visible:z-1',
                  'group-first/file:rounded-l-chip group-last/file:rounded-r-chip',
                  filled ? 'border-l-[color:var(--color-keycap-edge-on-accent)] group-first/file:border-l-transparent' : OUTLINE_CLASS,
                )}
              >
                <span className="flex w-full flex-wrap items-baseline justify-between gap-x-1">
                  {name}
                  <FileSize file={file} filled={filled} className="whitespace-nowrap text-label" />
                </span>
                <span className={cn('text-label leading-label font-normal', !filled && 'text-[color:var(--color-text-tertiary)]')}>{distros ?? t('linux.otherDistros')}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
