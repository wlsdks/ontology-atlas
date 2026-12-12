import { useFormatter, useTranslations } from 'use-intl';
import { Link } from '@/shared/ui/routing/link';
import { cn } from '@/shared/lib/cn';
import { PAGE_COLUMN, PAGE_GUTTER } from '@/shared/lib/public-pages/gateway-frame';
import { GatewayNav } from '@/widgets/gateway-chrome';
import { filesFor, publishedDayUtc, RELEASE_FILES, type ReleaseFiles, type SitePlatform } from '../../lib/release/release-files';
import { useVisitorDesktopPlatform, visitorCardPlatform } from '../../lib/release/visitor-platform';
import { INLINE_LINK_CLASS } from '../release/OtherComputers';
import { SiteFooter } from '../SiteFooter';
import { FileCheckSection } from './FileCheckSection';
import { OtherDevicesRow } from './OtherDevicesRow';
import { PlatformRow } from './PlatformRow';

const ROW_ORDER: readonly SitePlatform[] = ['mac', 'windows', 'linux'];

/** The release record's title and its entry's anchor on `/changelog`, when the build found the record. */
export interface ReleaseNote {
  title: string;
  anchor: string;
}

/**
 * Serves /download: the files of one release, the facts to check them by and the commands to do it.
 * Every name, size and hash comes from the generated release facts. Nothing moves on load.
 */
export function DownloadFilesPage({ releaseNote, release = RELEASE_FILES }: { releaseNote: ReleaseNote | null; release?: ReleaseFiles }) {
  const t = useTranslations('download.files');
  const tDownload = useTranslations('download');
  const format = useFormatter();
  const visitor = useVisitorDesktopPlatform();
  const thisComputer = visitorCardPlatform(visitor);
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
            <h1 className="text-hero-lg font-[var(--font-weight-signature)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)] [text-wrap:balance]">
              {t('title')}
            </h1>
            <p data-testid="download-release" className="mt-3 max-w-[var(--measure-prose)] text-body-lg leading-body-lg text-[color:var(--color-text-secondary)] [text-wrap:pretty]">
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
            <p className="mt-4 max-w-[var(--measure-prose)] break-keep text-title leading-title text-[color:var(--color-text-secondary)] [text-wrap:pretty]">{t('lead')}</p>

            {visitor === 'handheld' ? (
              <p data-testid="download-handheld" className="mt-6 max-w-[var(--measure-prose)] break-keep text-title leading-title text-[color:var(--color-text-primary)] [text-wrap:pretty]">
                {t.rich('handheld', {
                  sample: (chunks) => (
                    <Link to="/$locale/sample/" className={INLINE_LINK_CLASS}>
                      {chunks}
                    </Link>
                  ),
                })}
              </p>
            ) : null}

            <div data-testid="download-rows" className="mt-10 min-w-0 border-t border-[color:var(--color-divider)] sm:mt-12">
              {ROW_ORDER.map((platform) => (
                <PlatformRow
                  key={platform}
                  platform={platform}
                  files={filesFor(release, platform)}
                  tag={release.tag}
                  published={release.published}
                  thisComputer={thisComputer === platform}
                />
              ))}
              <OtherDevicesRow />
            </div>

            <FileCheckSection release={release} visitorShell={visitor === 'linux-arm' ? 'linux' : (thisComputer ?? 'mac')} />
          </div>
        </div>
        <SiteFooter />
      </main>
    </div>
  );
}
