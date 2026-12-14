import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { Link } from '@/shared/ui/routing/link';
import { cn } from '@/shared/lib/cn';
import { badgeClass } from '@/shared/ui/badge-class';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { filesFor, PLATFORM_NAME, type ReleaseFile, type ReleaseFiles, type SitePlatform } from '../../lib/release/release-files';
import { formatAssetSize } from '../../lib/release/release-state';
import { FileChecks } from './FileCheck';
import { NotInRelease } from './NotInRelease';
import { FILE_CTA, FORMAT_LABEL, PLATFORM_NOTES, useRequirement } from './platform-facts';
import { INLINE_LINK_CLASS } from './way-in-links';

/** Name, facts, files. Below `lg` the files sit under the facts; below `md` everything is one column. */
export const ROW_CLASS =
  'grid min-w-0 scroll-mt-28 gap-y-2 border-b border-[color:var(--color-divider)] py-5 md:grid-cols-[12rem_minmax(0,1fr)] md:gap-x-10 lg:grid-cols-[12rem_minmax(0,1fr)_auto]';
export const ROW_NAME_CLASS = 'text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]';
const DETAIL_CLASS = 'break-keep text-body-lg leading-body-lg text-[color:var(--color-text-secondary)] [text-wrap:pretty]';
const NOTE_CLASS = cn(DETAIL_CLASS, 'max-w-[var(--measure-prose)]');

/**
 * One system in the list of every file: its name, what it needs and its files on one line, and behind
 * one native disclosure how it opens, how it updates and how to check it. The row never depends on the
 * visitor, so a link to `#windows` lands on the same row for everyone, with scripts on or off.
 */
export function PlatformRow({ platform, release }: { platform: SitePlatform; release: ReleaseFiles }) {
  const t = useTranslations('download.files');
  const tDownload = useTranslations('download');
  const requirement = useRequirement();
  const files = filesFor(release, platform);
  const shipped = release.published && files.length > 0;
  const nameId = `download-row-${platform}-name`;

  return (
    <section id={platform} aria-labelledby={nameId} data-testid={`download-row-${platform}`} className={ROW_CLASS}>
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 self-start">
        <h3 id={nameId} className={ROW_NAME_CLASS}>
          {PLATFORM_NAME[platform]}
        </h3>
        {shipped && platform === 'windows' ? (
          <span className={badgeClass({ shape: 'tag', className: 'border border-[color:var(--color-border-strong)] text-[color:var(--color-text-secondary)]' })}>
            {t('statusBeta')} · {tDownload('windowsUnsignedShort')}
          </span>
        ) : null}
      </div>

      {release.published && files.length === 0 ? (
        <NotInRelease tag={release.tag} platform={PLATFORM_NAME[platform]} testId={`download-row-${platform}-missing`} className={cn(NOTE_CLASS, 'lg:col-span-2')} />
      ) : (
        <p className="min-w-0 text-body-lg leading-title text-[color:var(--color-text-secondary)] [text-wrap:pretty]">{requirement(platform)}</p>
      )}

      {release.published ? null : (
        <p className="text-body-lg leading-title text-[color:var(--color-text-secondary)] md:col-start-2 lg:col-start-3">{tDownload('factUnpublished')}</p>
      )}
      {shipped ? (
        <>
          <ul className="flex min-w-0 flex-wrap gap-x-6 md:col-start-2 lg:col-start-3 lg:justify-end">
            {files.map((file) => (
              <li key={file.fileName}>
                <FileLink file={file} />
              </li>
            ))}
          </ul>
          <details data-testid={`download-details-${platform}`} className="group min-w-0 md:col-start-2 lg:col-end-4">
            <summary className="touch-hit-expand inline-flex list-none items-center gap-1.5 rounded-chip text-body-lg leading-body-lg text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-primary)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)] group-open:text-[color:var(--color-text-primary)] [&::-webkit-details-marker]:hidden">
              <ChevronRight size={ICON_SIZE.sm} aria-hidden className="shrink-0 transition-transform group-open:rotate-90" />
              <span className="sr-only">{PLATFORM_NAME[platform]}: </span>
              {t('detailsLabel')}
            </summary>
            <div className="flex min-w-0 flex-col gap-6 pt-4 pb-3">
              <div className="flex max-w-[var(--measure-prose)] flex-col gap-3">
              <p className={DETAIL_CLASS}>{t(PLATFORM_NOTES[platform].opening)}</p>
              {/* SignPath Foundation asks the download page to name it and link the policy. */}
              {platform === 'windows' ? (
                <p data-testid="download-windows-signing" className={DETAIL_CLASS}>
                  {t.rich('windowsSigningNote', {
                    policy: (chunks) => (
                      <Link to="/$locale/guide/$segment/" params={{ segment: 'code-signing' }} className={INLINE_LINK_CLASS}>
                        {chunks}
                      </Link>
                    ),
                  })}
                </p>
              ) : null}
              <p className={DETAIL_CLASS}>{t(PLATFORM_NOTES[platform].update)}</p>
              </div>
              <FileChecks release={release} shell={platform} />
            </div>
          </details>
        </>
      ) : null}
    </section>
  );
}

function FileLink({ file }: { file: ReleaseFile }) {
  const t = useTranslations('download.files');
  const size = formatAssetSize(file.sizeBytes);
  return (
    <a
      href={file.downloadUrl}
      aria-label={`${t(FILE_CTA[file.format])} ${size}`}
      data-testid={`download-file-${file.format}`}
      className="inline-flex items-center gap-2 text-body-lg leading-title text-[color:var(--color-text-secondary)] max-md:min-h-[var(--touch-target-min)]"
    >
      <span className={INLINE_LINK_CLASS}>{FORMAT_LABEL[file.format]}</span>
      <span className="font-mono text-body">{size}</span>
    </a>
  );
}
