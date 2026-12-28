import { useFormatter, useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { PAGE_COLUMN, PAGE_GUTTER } from '@/shared/lib/public-pages/gateway-frame';
import { Link } from '@/shared/ui/routing/link';
import { GatewayNav } from '@/widgets/gateway-chrome';
import { filesFor, publishedDayUtc, RELEASE_FILES, type ReleaseFiles } from '../../lib/release/release-files';
import { useVisitorDesktopPlatform, visitorCardPlatform } from '../../lib/release/visitor-platform';
import { SiteFooter } from '../SiteFooter';
import { Differences } from './Differences';
import { FILE_COLUMNS, FileButtons } from './FileButtons';
import { FileCheckSection } from './FileCheckSection';
import { NextSteps } from './NextSteps';
import { Shot } from './Shot';
import { NOTE_CLASS } from './text-class';
import { INLINE_LINK_CLASS } from './way-in-links';

/** The release record's title and its entry's anchor on `/changelog`, when the build found the record. */
export interface ReleaseNote {
  title: string;
  anchor: string;
}

const LEAD_CLASS = 'break-keep text-title leading-title [text-wrap:pretty]';

/**
 * Serves /download, the first page of Atlas many people meet: every file as a button, then one real
 * window of the app whose lightest part is the agent's report, what to do once the file is here, what
 * differs per system, and the file check folded. Every name, size and hash comes from the generated
 * release facts. Nothing moves on load.
 */
export function DownloadFilesPage({ releaseNote, release = RELEASE_FILES }: { releaseNote: ReleaseNote | null; release?: ReleaseFiles }) {
  const t = useTranslations('download.files');
  const tDownload = useTranslations('download');
  const visitor = useVisitorDesktopPlatform();
  const thisComputer = visitorCardPlatform(visitor);
  /** Whose first step is told: the visitor's system, or the Mac's when this release has no file for them. */
  const stepsFor = thisComputer && filesFor(release, thisComputer).length > 0 ? thisComputer : 'mac';

  return (
    <div className="relative flex min-h-full w-full flex-col">
      <GatewayNav />
      <main id="main" tabIndex={-1} className="flex min-w-0 flex-1 flex-col">
        <div className={cn(PAGE_GUTTER, 'pt-8')}>
          <div className={cn(PAGE_COLUMN, 'min-w-0')}>
            <header className={cn('grid min-w-0 xl:gap-x-4', FILE_COLUMNS)}>
              <h1 className="text-hero-lg leading-hero-lg font-[var(--font-weight-signature)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)] [text-wrap:balance] xl:col-span-3 xl:text-hero-xl xl:leading-hero-xl">
                {t('headline')}
              </h1>
              <div className="mt-2 text-[color:var(--color-text-secondary)] xl:col-span-2">
                <p className={LEAD_CLASS}>{t('lead')}</p>
                <p className={LEAD_CLASS}>{t('terms')}</p>
              </div>
              <ReleaseLine release={release} releaseNote={releaseNote} />
            </header>

            {visitor === 'handheld' || visitor === 'linux-arm' ? (
              <p data-testid="download-no-file" className={cn(LEAD_CLASS, 'mt-6 font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]')}>
                {t(visitor === 'handheld' ? 'handheld' : 'linuxArm')}
              </p>
            ) : null}

            <div className={cn('mb-6', visitor === 'handheld' || visitor === 'linux-arm' ? 'mt-3' : 'mt-6')}>
              {release.published ? <FileButtons release={release} thisComputer={thisComputer} /> : <p className={NOTE_CLASS}>{tDownload('factUnpublished')}</p>}
            </div>

            {/* The window's foot is the next band's top edge, so it reads as one window standing behind it. */}
            <div className="aspect-[1376/508] overflow-hidden rounded-t-panel border border-b-0 border-[color:var(--color-border-strong)]">
              <Shot name="download-report" alt={t('shot.alt')} eager />
            </div>
          </div>
        </div>

        <div className={cn(PAGE_GUTTER, 'border-t border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] pt-3 pb-12')}>
          <div className={cn(PAGE_COLUMN, 'min-w-0')}>
            {/* Under the report, which starts at this share of the window. */}
            <p className={cn(NOTE_CLASS, 'mb-6 xl:ml-[58.98%] xl:pl-4')}>{t('shot.caption')}</p>
            <NextSteps platform={stepsFor} files={filesFor(release, stepsFor)} />
          </div>
        </div>

        <div className={cn(PAGE_GUTTER, 'pt-12')}>
          <div className={cn(PAGE_COLUMN, 'min-w-0')}>
            <Differences />
            <FileCheckSection release={release} visitorShell={visitor === 'linux-arm' ? 'linux' : (thisComputer ?? 'mac')} />
          </div>
        </div>
        <SiteFooter />
      </main>
    </div>
  );
}

/** The tag is a link, so the translated line is split around it. */
function ReleaseLine({ release, releaseNote }: { release: ReleaseFiles; releaseNote: ReleaseNote | null }) {
  const t = useTranslations('download.files');
  const tDownload = useTranslations('download');
  const format = useFormatter();
  const day = publishedDayUtc(release.publishedAt);
  const [before = '', after = ''] = day
    ? t('release', { tag: release.tag, date: format.dateTime(day, { dateStyle: 'long', timeZone: 'UTC' }) }).split(release.tag)
    : ['', ` ${tDownload('factUnpublished')}`];
  return (
    <p data-testid="download-release" className={cn(NOTE_CLASS, 'mt-3 self-end xl:mt-0 xl:pb-0.5')}>
      {before}
      <a href={release.releaseUrl} target="_blank" rel="noreferrer noopener" className={INLINE_LINK_CLASS}>
        {release.tag}
      </a>
      {after}
      {releaseNote && release.published ? (
        <Link to="/$locale/changelog/" hash={releaseNote.anchor} data-testid="download-release-changes" className={cn(INLINE_LINK_CLASS, 'ml-3')}>
          {t('changesLink')}
        </Link>
      ) : null}
    </p>
  );
}
