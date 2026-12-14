import { useFormatter, useTranslations } from 'use-intl';
import { Link } from '@/shared/ui/routing/link';
import { cn } from '@/shared/lib/cn';
import { PAGE_COLUMN, PAGE_GUTTER } from '@/shared/lib/public-pages/gateway-frame';
import { GatewayNav } from '@/widgets/gateway-chrome';
import { publishedDayUtc, RELEASE_FILES, type ReleaseFiles, type SitePlatform } from '../../lib/release/release-files';
import { useVisitorDesktopPlatform } from '../../lib/release/visitor-platform';
import { INLINE_LINK_CLASS } from './way-in-links';
import { SiteFooter } from '../SiteFooter';
import { LeadFile } from './LeadFile';
import { MapPicture } from './MapPicture';
import { OtherDevicesRow } from './OtherDevicesRow';
import { PlatformRow } from './PlatformRow';
import { useOpenLinkedRow } from './use-open-linked-row';

const ROW_ORDER: readonly SitePlatform[] = ['mac', 'windows', 'linux'];

/** The release record's title and its entry's anchor on `/changelog`, when the build found the record. */
export interface ReleaseNote {
  title: string;
  anchor: string;
}

/**
 * Serves /download: the one file the visitor needs beside the map it opens, then every file of the
 * release in one list that never depends on the guess. Every name, size and hash comes from the
 * generated release facts. Nothing in the list moves on load.
 */
export function DownloadFilesPage({ releaseNote, release = RELEASE_FILES }: { releaseNote: ReleaseNote | null; release?: ReleaseFiles }) {
  const t = useTranslations('download.files');
  const tDownload = useTranslations('download');
  const format = useFormatter();
  const visitor = useVisitorDesktopPlatform();
  useOpenLinkedRow();
  const publishedDay = publishedDayUtc(release.publishedAt);
  /** The tag is a link and a fact in mono, so the translated line is split around it. */
  const [before = '', after = ''] = publishedDay
    ? t('release', { tag: release.tag, date: format.dateTime(publishedDay, { dateStyle: 'medium', timeZone: 'UTC' }) }).split(release.tag)
    : ['', ` · ${tDownload('factUnpublished')}`];
  const releaseLine = { before, after };

  return (
    <div className="relative flex min-h-full w-full flex-col">
      <GatewayNav />
      <main id="main" tabIndex={-1} className="flex min-w-0 flex-1 flex-col">
        <div className={cn(PAGE_GUTTER, 'pt-10 sm:pt-16')}>
          <div className={cn(PAGE_COLUMN, 'min-w-0')}>
            {/* The height is the tallest lead's, three Linux buttons, so a guess never moves the list. */}
            <div className="grid min-w-0 items-start gap-x-14 lg:min-h-[23.5rem] lg:grid-cols-[minmax(0,1fr)_auto]">
              <div className="min-w-0 max-lg:max-w-[var(--measure-prose)]">
                <h1 className="break-keep text-hero-lg font-[var(--font-weight-signature)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)] [text-wrap:balance]">
                  {t('title')}
                </h1>
                <p data-testid="download-release" className="mt-3 text-body-lg leading-body-lg text-[color:var(--color-text-secondary)] [text-wrap:pretty]">
                  {releaseLine.before}
                  <a href={release.releaseUrl} target="_blank" rel="noreferrer noopener" className={cn(INLINE_LINK_CLASS, 'font-mono font-normal')}>
                    {release.tag}
                  </a>
                  {releaseLine.after}
                  {releaseNote && release.published ? (
                    <>
                      {' · '}
                      <Link to="/$locale/changelog/" hash={releaseNote.anchor} data-testid="download-release-changes" className={INLINE_LINK_CLASS}>
                        {t('changesLink')}
                      </Link>
                    </>
                  ) : null}
                </p>
                <p className="mt-4 break-keep text-title leading-title text-[color:var(--color-text-secondary)] [text-wrap:pretty]">{t('lead')}</p>
                <LeadFile release={release} visitor={visitor} />
              </div>
              <MapPicture />
            </div>

            <h2 className="mt-14 text-display leading-display font-[var(--font-weight-strong)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]">
              {tDownload('heroAllFiles')}
            </h2>
            <div data-testid="download-rows" className="mt-5 min-w-0 border-t border-[color:var(--color-divider)]">
              {ROW_ORDER.map((platform) => (
                <PlatformRow key={platform} platform={platform} release={release} />
              ))}
              <OtherDevicesRow />
            </div>
          </div>
        </div>
        <SiteFooter />
      </main>
    </div>
  );
}
