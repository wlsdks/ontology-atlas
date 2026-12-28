import { useFormatter, useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { PAGE_COLUMN, PAGE_GUTTER } from '@/shared/lib/public-pages/gateway-frame';
import { Link } from '@/shared/ui/routing/link';
import { GatewayNav } from '@/widgets/gateway-chrome';
import { filesFor, publishedDayUtc, RELEASE_FILES, type ReleaseFiles } from '../../lib/release/release-files';
import { useVisitorDesktopPlatform, visitorCardPlatform } from '../../lib/release/visitor-platform';
import { SiteFooter } from '../SiteFooter';
import { Differences } from './Differences';
import { FileButtons } from './FileButtons';
import { FileCheckSection } from './FileCheckSection';
import { NextSteps } from './NextSteps';
import { Shot } from './Shot';
import { NOTE_CLASS } from './text-class';
import { INLINE_LINK_CLASS, SENTENCE_LINKS } from './way-in-links';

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
  const visitor = useVisitorDesktopPlatform();
  const thisComputer = visitorCardPlatform(visitor);
  const noFile = visitor === 'handheld' ? 'handheld' : visitor === 'linux-arm' ? 'linuxArm' : null;
  /** Whose first step is told: the visitor's system, or the Mac's when this release has no file for them. */
  const stepsFor = thisComputer && filesFor(release, thisComputer).length > 0 ? thisComputer : 'mac';

  return (
    <div className="relative flex min-h-full w-full flex-col">
      <GatewayNav />
      <main id="main" tabIndex={-1} className="flex min-w-0 flex-1 flex-col">
        <div className={cn(PAGE_GUTTER, 'pt-8')}>
          <div className={cn(PAGE_COLUMN, 'min-w-0')}>
            <header className="min-w-0">
              <h1 className="text-hero-lg leading-hero-lg font-[var(--font-weight-signature)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)] [text-wrap:balance] xl:text-hero-xl xl:leading-hero-xl">
                {t('headline')}
              </h1>
              <div className="mt-2 text-[color:var(--color-text-secondary)]">
                <p className={LEAD_CLASS}>{t('lead')}</p>
                {/* In the place of the terms, so the buttons stay where they are once the visitor's device is known. */}
                {noFile ? (
                  <p data-testid="download-no-file" className={cn(LEAD_CLASS, 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]')}>
                    {t(noFile)}
                  </p>
                ) : (
                  <p className={LEAD_CLASS}>{t('terms')}</p>
                )}
              </div>
              <ReleaseLine release={release} releaseNote={releaseNote} />
            </header>

            <div className="my-6">
              {release.published ? <FileButtons release={release} thisComputer={thisComputer} /> : <p className={NOTE_CLASS}>{t.rich('missingEarlier', SENTENCE_LINKS)}</p>}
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
            <p className={cn(NOTE_CLASS, 'mb-6 xl:ml-[58.98%] xl:pl-6')}>{t('shot.caption')}</p>
            {release.published ? <NextSteps platform={stepsFor} files={filesFor(release, stepsFor)} /> : null}
          </div>
        </div>

        <div className={cn(PAGE_GUTTER, 'pt-12')}>
          <div className={cn(PAGE_COLUMN, 'min-w-0')}>
            <Differences told={release.published ? stepsFor : null} />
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
    <p data-testid="download-release" className={cn(NOTE_CLASS, 'mt-1')}>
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
