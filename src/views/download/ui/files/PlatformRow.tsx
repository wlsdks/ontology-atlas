import type { ReactNode } from 'react';
import { Download } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { Link } from '@/shared/ui/routing/link';
import { cn } from '@/shared/lib/cn';
import { buttonVariants } from '@/shared/ui';
import { badgeClass } from '@/shared/ui/badge-class';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { RELEASE_MIN_MACOS, RELEASE_MIN_WINDOWS } from '../../lib/release/release-facts';
import { PLATFORM_NAME, type ReleaseFile, type SitePlatform } from '../../lib/release/release-files';
import { formatAssetSize } from '../../lib/release/release-state';
import { INLINE_LINK_CLASS } from '../release/OtherComputers';
import { NotInRelease } from './NotInRelease';

const LINUX_BUTTON_COPY = {
  deb: { cta: 'linuxDebCta', hint: 'linuxDebHint' },
  rpm: { cta: 'linuxRpmCta', hint: 'linuxRpmHint' },
  appimage: { cta: 'linuxAppImageCta', hint: 'linuxAppImageHint' },
} as const;

/** What its system says when the file is opened, then how a newer version arrives: every row in that order. */
const ROW_NOTES = {
  mac: ['macSignedNote', 'macUpdateNote'],
  windows: ['windowsUnsignedNote', 'windowsUpdateNote'],
  linux: ['linuxAppImageNote', 'linuxUpdateNote'],
} as const satisfies Record<SitePlatform, readonly string[]>;

/**
 * Every row shares these columns, so each row's first file button sits at the same height in it. Between `md` and
 * `xl` the files sit under the facts: three columns there would leave the facts a column too narrow to read.
 */
export const ROW_CLASS =
  'grid min-w-0 scroll-mt-28 gap-y-3 border-b border-[color:var(--color-divider)] py-6 md:grid-cols-[12rem_minmax(0,1fr)] md:gap-x-10 xl:grid-cols-[12rem_minmax(0,1fr)_minmax(0,22rem)]';
const FACT_SHAPE_CLASS = 'max-w-[var(--measure-prose)] text-body-lg leading-body-lg [text-wrap:pretty]';
const FACT_CLASS = cn(FACT_SHAPE_CLASS, 'text-[color:var(--color-text-secondary)]');

/**
 * One platform's row: its name, what it needs, what to expect on opening and updating, and its files. Only the visitor's Mac or Windows file
 * is filled; Linux keeps three equal outline buttons because a user agent cannot name the distribution.
 * "This computer" is in every row and shown in one, so the guess moves no row.
 */
export function PlatformRow({
  platform,
  files,
  tag,
  published,
  thisComputer,
}: {
  platform: SitePlatform;
  files: readonly ReleaseFile[];
  tag: string;
  published: boolean;
  thisComputer: boolean;
}) {
  const t = useTranslations('download.files');
  const tDownload = useTranslations('download');
  const shipped = published && files.length > 0;
  const requires =
    platform === 'mac'
      ? t('macRequires', { min: RELEASE_MIN_MACOS })
      : platform === 'windows'
        ? t('windowsRequires', { min: RELEASE_MIN_WINDOWS })
        : t('linuxRequires');
  const notes = shipped ? ROW_NOTES[platform] : [];

  return (
    <section
      id={platform}
      aria-labelledby={`download-row-${platform}-name`}
      data-testid={`download-row-${platform}`}
      data-this-computer={thisComputer || undefined}
      className={ROW_CLASS}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 self-start">
        <h2
          id={`download-row-${platform}-name`}
          className="text-display leading-display font-[var(--font-weight-strong)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]"
        >
          {PLATFORM_NAME[platform]}
        </h2>
        {shipped ? (
          <span className={badgeClass({ shape: 'tag', className: 'border border-[color:var(--color-border-strong)] text-[color:var(--color-text-secondary)]' })}>
            {platform === 'windows' ? t('statusBeta') : t('statusRelease')}
          </span>
        ) : null}
        <span
          data-testid={thisComputer ? 'download-this-computer' : undefined}
          aria-hidden={!thisComputer || undefined}
          className={cn('text-body-lg leading-body-lg text-[color:var(--color-text-primary)] md:basis-full', !thisComputer && 'invisible')}
        >
          {t('thisComputer')}
        </span>
      </div>

      <div className="flex min-w-0 flex-col gap-2.5">
        <p className={cn(FACT_SHAPE_CLASS, 'text-[color:var(--color-text-primary)]')}>{requires}</p>
        {notes.map((note) => (
          <p key={note} className={FACT_CLASS}>
            {t(note)}
          </p>
        ))}
      </div>

      <div className="mt-1 flex min-w-0 flex-col gap-2.5 md:col-start-2 md:max-w-[22rem] xl:col-start-auto xl:mt-0 xl:max-w-none">
        {!published ? (
          <p className={FACT_CLASS}>{tDownload('factUnpublished')}</p>
        ) : files.length === 0 ? (
          <NotInRelease tag={tag} platform={PLATFORM_NAME[platform]} testId={`download-row-${platform}-missing`} className={FACT_CLASS} />
        ) : (
          files.map((file) => {
            const filled = thisComputer && platform !== 'linux';
            const linux = platform === 'linux' ? LINUX_BUTTON_COPY[file.format as keyof typeof LINUX_BUTTON_COPY] : null;
            return (
              <FileButton key={file.fileName} file={file} filled={filled}>
                {linux ? (
                  <span className="flex min-w-0 flex-col">
                    <span>{t(linux.cta)}</span>
                    <span className="text-body leading-body font-normal text-[color:var(--color-text-tertiary)]">{t(linux.hint)}</span>
                  </span>
                ) : (
                  t(file.format === 'dmg' ? 'filesCtaDmg' : 'filesCtaExe')
                )}
              </FileButton>
            );
          })
        )}
        {/* SignPath Foundation requires the download page to name it and link the policy. Under the button, where the row has room. */}
        {platform === 'windows' && shipped ? (
          <p data-testid="download-windows-signing" className={FACT_CLASS}>
            {t.rich('windowsSigningNote', {
              policy: (chunks) => (
                <Link to="/$locale/guide/$segment/" params={{ segment: 'code-signing' }} className={INLINE_LINK_CLASS}>
                  {chunks}
                </Link>
              ),
            })}
          </p>
        ) : null}
      </div>
    </section>
  );
}

function FileButton({ file, filled, children }: { file: ReleaseFile; filled: boolean; children: ReactNode }) {
  return (
    <a
      href={file.downloadUrl}
      data-testid={`download-file-${file.format}`}
      className={cn(
        buttonVariants(filled ? { size: 'lg' } : { variant: 'outline', size: 'lg' }),
        'h-auto min-h-11 w-full justify-start px-4 py-2 text-left',
      )}
    >
      <Download size={ICON_SIZE.lg} aria-hidden className="shrink-0" />
      {children}
      <span
        className={cn(
          'ml-auto shrink-0 font-mono text-body leading-body',
          filled ? 'text-[color:var(--color-text-on-accent)]' : 'text-[color:var(--color-text-secondary)]',
        )}
      >
        {formatAssetSize(file.sizeBytes)}
      </span>
    </a>
  );
}
