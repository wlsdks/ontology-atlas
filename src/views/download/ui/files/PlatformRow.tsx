import type { ReactNode } from 'react';
import { ChevronRight, Download } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { Link } from '@/shared/ui/routing/link';
import { cn } from '@/shared/lib/cn';
import { buttonVariants } from '@/shared/ui';
import { badgeClass } from '@/shared/ui/badge-class';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { RELEASE_MIN_MACOS, RELEASE_MIN_WINDOWS } from '../../lib/release/release-facts';
import { PLATFORM_NAME, type ReleaseFile, type SitePlatform } from '../../lib/release/release-files';
import { formatAssetSize } from '../../lib/release/release-state';
import { INLINE_LINK_CLASS } from './way-in-links';
import { NotInRelease } from './NotInRelease';

const LINUX_BUTTON_COPY = {
  deb: { cta: 'linuxDebCta', hint: 'linuxDebHint' },
  rpm: { cta: 'linuxRpmCta', hint: 'linuxRpmHint' },
  appimage: { cta: 'linuxAppImageCta', hint: 'linuxAppImageHint' },
} as const;

/** What a reader needs before the press: beyond what works there and what it needs, only what would surprise them. */
const ROW_NOTES = {
  mac: ['mac.loginItem'],
  windows: ['windows.terminal', 'windows.unsigned'],
  linux: [],
} as const satisfies Record<SitePlatform, readonly string[]>;

/** Read once the file is here, so it folds: how it opens, then how a newer version arrives. */
const INSTALL_NOTES = {
  mac: ['mac.signed', 'mac.update'],
  windows: ['windows.managed'],
  linux: ['linux.appImage', 'linux.update'],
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
 * One platform's row: its name, what works there, what it needs, and its files; installing and updating fold. Only the visitor's Mac or Windows file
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
      ? t('mac.requires', { min: RELEASE_MIN_MACOS })
      : platform === 'windows'
        ? t('windows.requires', { min: RELEASE_MIN_WINDOWS })
        : t('linux.requires');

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
        {shipped ? (
          <p data-testid={`download-works-${platform}`} className={cn(FACT_SHAPE_CLASS, 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]')}>
            {t(`${platform}.works`)}
          </p>
        ) : null}
        <p className={FACT_CLASS}>{requires}</p>
        {shipped ? (
          <>
            {ROW_NOTES[platform].map((note) => (
              <p key={note} className={FACT_CLASS}>
                {t(note)}
              </p>
            ))}
            <details data-testid={`download-install-${platform}`} className={cn(FACT_CLASS, 'group')}>
              <summary className="touch-hit-expand flex w-fit list-none items-center gap-1.5 rounded-chip text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-primary)] [&::-webkit-details-marker]:hidden">
                <ChevronRight size={ICON_SIZE.sm} aria-hidden className="shrink-0 group-open:rotate-90" />
                {t('install')}
              </summary>
              {INSTALL_NOTES[platform].map((note) => (
                <p key={note} className="mt-2">
                  {t(note)}
                </p>
              ))}
              {/* SignPath Foundation requires the download page to name it and link the policy. */}
              {platform === 'windows' ? (
                <p data-testid="download-windows-signing" className="mt-2">
                  {t.rich('windows.signing', {
                    policy: (chunks) => (
                      <Link to="/$locale/guide/$segment/" params={{ segment: 'code-signing' }} className={INLINE_LINK_CLASS}>
                        {chunks}
                      </Link>
                    ),
                  })}
                </p>
              ) : null}
            </details>
          </>
        ) : null}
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
