import { Download } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { buttonVariants } from '@/shared/ui';
import { badgeClass } from '@/shared/ui/badge-class';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { RELEASE_MIN_MACOS, RELEASE_MIN_WINDOWS } from '../../lib/release/release-facts';
import { PLATFORM_NAME, type ReleaseFile, type SitePlatform } from '../../lib/release/release-files';
import { formatAssetSize } from '../../lib/release/release-state';
import { NotInRelease } from './NotInRelease';

const LINUX_BUTTON_COPY = {
  deb: { cta: 'linuxDebCta', hint: 'linuxDebHint' },
  rpm: { cta: 'linuxRpmCta', hint: 'linuxRpmHint' },
  appimage: { cta: 'linuxAppImageCta', hint: 'linuxAppImageHint' },
} as const;

/**
 * One platform's files. The visitor's card wears a plain strong outline and the "This computer" label;
 * only its Mac or Windows button is filled, and Linux keeps three equal outline buttons because a user
 * agent cannot name the distribution.
 */
export function PlatformCard({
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
  const requires =
    platform === 'mac'
      ? t('macRequires', { min: RELEASE_MIN_MACOS })
      : platform === 'windows'
        ? t('windowsRequires', { min: RELEASE_MIN_WINDOWS })
        : t('linuxRequires');
  const status = platform === 'windows' ? t('statusBeta') : t('statusRelease');
  const filled = thisComputer && platform !== 'linux';

  return (
    <section
      id={platform}
      aria-labelledby={`download-card-${platform}-name`}
      data-testid={`download-card-${platform}`}
      data-this-computer={thisComputer || undefined}
      className={cn(
        'flex min-w-0 scroll-mt-28 flex-col rounded-card border bg-[color:var(--color-panel)] p-5 sm:p-6',
        thisComputer ? 'border-[color:var(--color-border-strong)]' : 'border-[color:var(--color-divider)]',
      )}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h2
          id={`download-card-${platform}-name`}
          className="text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]"
        >
          {PLATFORM_NAME[platform]}
        </h2>
        {published && files.length > 0 ? (
          <span className={badgeClass({ shape: 'tag', className: 'border border-[color:var(--color-border-strong)] text-[color:var(--color-text-secondary)]' })}>
            {status}
          </span>
        ) : null}
        {thisComputer ? (
          <span data-testid="download-this-computer" className="ml-auto text-label leading-label text-[color:var(--color-text-primary)]">
            {t('thisComputer')}
          </span>
        ) : null}
      </div>
      <p className="mt-3 text-body leading-body text-[color:var(--color-text-secondary)] [text-wrap:pretty]">{requires}</p>

      <div className="mt-5 flex min-w-0 flex-col gap-3">
        {!published ? (
          <p className="text-body leading-body text-[color:var(--color-text-secondary)]">{tDownload('factUnpublished')}</p>
        ) : files.length === 0 ? (
          <NotInRelease
            tag={tag}
            platform={PLATFORM_NAME[platform]}
            testId={`download-card-${platform}-missing`}
            className="text-body leading-body text-[color:var(--color-text-secondary)] [text-wrap:pretty]"
          />
        ) : platform === 'linux' ? (
          <>
            {files.map((file) => {
              const copy = LINUX_BUTTON_COPY[file.format as keyof typeof LINUX_BUTTON_COPY];
              return (
                <a
                  key={file.fileName}
                  href={file.downloadUrl}
                  data-testid={`download-file-${file.format}`}
                  className={cn(buttonVariants({ variant: 'outline', size: 'lg' }), 'h-auto min-h-[var(--touch-target-min)] w-full justify-start px-4 py-2 text-left')}
                >
                  <Download size={ICON_SIZE.lg} aria-hidden className="shrink-0" />
                  <span className="flex min-w-0 flex-col">
                    <span>{t(copy.cta)}</span>
                    <span className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t(copy.hint)}</span>
                  </span>
                  <FileSize bytes={file.sizeBytes} onFill={false} />
                </a>
              );
            })}
            <p className="text-label leading-label text-[color:var(--color-text-secondary)] [text-wrap:pretty]">{t('linuxAppImageNote')}</p>
          </>
        ) : (
          files.map((file) => (
            <div key={file.fileName} className="flex min-w-0 flex-col gap-3">
              {platform === 'windows' ? (
                <p className="text-label leading-label text-[color:var(--color-text-secondary)] [text-wrap:pretty]">{t('windowsUnsignedNote')}</p>
              ) : null}
              <a
                href={file.downloadUrl}
                data-testid={`download-file-${file.format}`}
                className={cn(buttonVariants(filled ? { size: 'lg' } : { variant: 'outline', size: 'lg' }), 'w-full justify-start px-4')}
              >
                <Download size={ICON_SIZE.lg} aria-hidden className="shrink-0" />
                {t(file.format === 'dmg' ? 'filesCtaDmg' : 'filesCtaExe')}
                <FileSize bytes={file.sizeBytes} onFill={filled} />
              </a>
            </div>
          ))
        )}
      </div>
    </section>
  );
}

function FileSize({ bytes, onFill }: { bytes: number; onFill: boolean }) {
  return (
    <span
      className={cn(
        'ml-auto shrink-0 font-mono text-label leading-label',
        onFill ? 'text-[color:var(--color-text-on-accent)]' : 'text-[color:var(--color-text-secondary)]',
      )}
    >
      {formatAssetSize(bytes)}
    </span>
  );
}
