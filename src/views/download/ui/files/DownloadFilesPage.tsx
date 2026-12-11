import { useEffect } from 'react';
import { useFormatter, useLocale, useTranslations } from 'use-intl';
import { Link } from '@/shared/ui/routing/link';
import { cn } from '@/shared/lib/cn';
import { PAGE_COLUMN, PAGE_GUTTER } from '@/shared/lib/public-pages/gateway-frame';
import { controlClass } from '@/shared/ui/control-class';
import { GatewayNav } from '@/widgets/gateway-chrome';
import { filesFor, publishedDayUtc, RELEASE_FILES, type ReleaseFiles, type SitePlatform } from '../../lib/release/release-files';
import { useVisitorDesktopPlatform, visitorCardPlatform } from '../../lib/release/visitor-platform';
import { INLINE_LINK_CLASS, OtherComputers } from '../release/OtherComputers';
import { SiteFooter } from '../SiteFooter';
import { FileCheckSection } from './FileCheckSection';
import { PlatformCard } from './PlatformCard';

const CARD_ORDER: readonly SitePlatform[] = ['mac', 'windows', 'linux'];

/** Sections of the landing that old `/download#…` links name; they now live on `/overview`. */
const OVERVIEW_SECTIONS = new Set(['faq', 'screens', 'demo', 'source', 'start', 'build']);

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
  const format = useFormatter();
  const locale = useLocale();
  const visitor = useVisitorDesktopPlatform();
  const thisComputer = visitorCardPlatform(visitor);
  const publishedDay = publishedDayUtc(release.publishedAt);
  /** The tag is a link and a fact in mono, so the translated line is split around it. */
  const [before = '', after = ''] = t('release', {
    tag: release.tag,
    date: publishedDay ? format.dateTime(publishedDay, { dateStyle: 'medium', timeZone: 'UTC' }) : '',
  }).split(release.tag);
  const releaseLine = { before, after };

  useEffect(() => {
    const section = window.location.hash.slice(1);
    if (OVERVIEW_SECTIONS.has(section)) window.location.replace(`/${locale}/overview/#${section}`);
  }, [locale]);

  return (
    <div className="relative flex min-h-full w-full flex-col">
      <GatewayNav />
      <main id="main" tabIndex={-1} className="flex min-w-0 flex-1 flex-col">
        <div className={cn(PAGE_GUTTER, 'pt-12 sm:pt-16')}>
          <div className={cn(PAGE_COLUMN, 'min-w-0')}>
            <h1 className="text-hero leading-hero font-[var(--font-weight-strong)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)] [text-wrap:balance]">
              {t('title')}
            </h1>
            <p data-testid="download-release" className="mt-3 text-body leading-body text-[color:var(--color-text-secondary)] [text-wrap:pretty]">
              {releaseLine.before}
              <a href={release.releaseUrl} target="_blank" rel="noreferrer noopener" className={cn(INLINE_LINK_CLASS, 'font-mono font-normal')}>
                {release.tag}
              </a>
              {releaseLine.after}
              {releaseNote ? (
                <>
                  {' · '}
                  <Link to="/$locale/changelog/" hash={releaseNote.anchor} data-testid="download-release-changes" className={INLINE_LINK_CLASS}>
                    {t('releaseChanges', { tag: release.tag, title: releaseNote.title })}
                  </Link>
                </>
              ) : null}
            </p>
            <p className="mt-5 max-w-prose text-body-lg leading-body-lg text-[color:var(--color-text-primary)] [text-wrap:pretty]">{t('lead')}</p>
            <Link
              to="/$locale/overview/"
              data-testid="download-overview-link"
              className={controlClass({ shape: 'link', size: 'lg', tone: 'accent', className: 'touch-hit-expand mt-2 w-fit' })}
            >
              {t('overviewLink')}
            </Link>

            {visitor === 'handheld' ? (
              <p data-testid="download-handheld" className="mt-8 max-w-prose text-body-lg leading-body-lg text-[color:var(--color-text-primary)] [text-wrap:pretty]">
                {t.rich('handheld', {
                  sample: (chunks) => (
                    <Link to="/$locale/sample/" className={INLINE_LINK_CLASS}>
                      {chunks}
                    </Link>
                  ),
                })}
              </p>
            ) : null}

            <div data-testid="download-cards" className="mt-10 grid min-w-0 gap-4 md:grid-cols-3">
              {CARD_ORDER.map((platform) => (
                <PlatformCard
                  key={platform}
                  platform={platform}
                  files={filesFor(release, platform)}
                  tag={release.tag}
                  published={release.published}
                  thisComputer={thisComputer === platform}
                />
              ))}
            </div>
            <OtherComputers className="mt-6 max-w-prose" />

            <FileCheckSection release={release} visitorShell={thisComputer ?? 'mac'} />
          </div>
        </div>
        <SiteFooter />
      </main>
    </div>
  );
}
