import { useFormatter, useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { Link } from '@/shared/ui/routing/link';
import { GatewayNav } from '@/widgets/gateway-chrome';
import { filesFor, publishedDayUtc, RELEASE_FILES, type ReleaseFiles } from '../../lib/release/release-files';
import { noFileReason, useVisitorDesktopPlatform, visitorCardPlatform } from '../../lib/release/visitor-platform';
import { CoreParts } from '../core/CoreParts';
import look from '../look.module.css';
import { OpeningSection } from '../opening/OpeningSection';
import { Fold } from '../phone/Fold';
import { PhoneDock } from '../phone/PhoneDock';
import { PhoneStory } from '../phone/PhoneStory';
import phone from '../phone/phone-page.module.css';
import opening from '../opening/opening.module.css';
import { SiteFooter } from '../SiteFooter';
import { ShownWindow } from '../window/ShownWindow';
import { Differences } from './Differences';
import { FileButtons } from './FileButtons';
import { FileCheckSection } from './FileCheckSection';
import { NextSteps } from './NextSteps';
import { OwnFile } from './OwnFile';
import { Terms } from './Terms';
import { NOTE_CLASS } from './text-class';
import { INLINE_LINK_CLASS, SENTENCE_LINKS } from './way-in-links';

/** The release record's title and its entry's anchor on `/changelog`, when the build found the record. */
export interface ReleaseNote {
  title: string;
  anchor: string;
}

/** Everything under the pictures stands in one column on the page's middle. */
const COLUMN = 'mx-auto w-full max-w-[65rem] min-w-0';
const FILES_TITLE_ID = 'download-files-title';
const NEEDS_ID = 'download-needs';

/**
 * Serves /download, the first page of Atlas many people meet: a moving picture of what Atlas shows,
 * with the visitor's own file on it; the app's window with a task that ends in its report; then every
 * file, what to do once it is here, what differs per system, and the file check folded. A phone, which
 * can run none of it, gets a story its finger moves, a button that sends the page to a computer, and
 * the same parts folded. Every name, size and hash comes from the generated release facts.
 */
export function DownloadFilesPage({ releaseNote, release = RELEASE_FILES }: { releaseNote: ReleaseNote | null; release?: ReleaseFiles }) {
  const t = useTranslations('download.files');
  const tDownload = useTranslations('download');
  const visitor = useVisitorDesktopPlatform();
  const thisComputer = visitorCardPlatform(visitor);
  const noFile = noFileReason(visitor);
  /** Whose first step is told: the visitor's system, or the Mac's when this release has no file for them. */
  const stepsFor = thisComputer && filesFor(release, thisComputer).length > 0 ? thisComputer : 'mac';

  const isHandheld = noFile === 'handheld';

  return (
    <div className={`${look.page} relative flex min-h-full w-full flex-col`}>
      <GatewayNav overPicture />
      <main id="main" tabIndex={-1} className="flex min-w-0 flex-1 flex-col">
        <PhoneStory />
        <OpeningSection terms={<Terms id={NEEDS_ID} release={release} thisComputer={thisComputer} />}>
          <p className={opening.lead}>{t('lead')}</p>
          <OwnFile release={release} thisComputer={thisComputer} noFile={noFile} testId="download-hero" needsId={NEEDS_ID} />
        </OpeningSection>
        <ShownWindow />
        <div className={phone.parts}>
          <p className={phone.only}>
            {tDownload('window.legend')}
            {noFile && !isHandheld ? <span className="mt-3 block">{t(noFile)}</span> : null}
          </p>
        </div>
        <CoreParts />
        {/* The light beside the steps reaches past a narrow window, which must not scroll sideways for it. */}
        <div className={cn('overflow-x-clip px-4 md:px-6', phone.parts)}>
          <section id="files" aria-labelledby={FILES_TITLE_ID} className={cn(COLUMN, 'scroll-mt-16 md:scroll-mt-0 md:pt-24')}>
            <Fold titleId={FILES_TITLE_ID} title={t('filesTitle')}>
              <ReleaseLine release={release} releaseNote={releaseNote} />
              <div className="mt-8 md:mt-10">
                {release.published ? <FileButtons release={release} thisComputer={thisComputer} /> : <p className={cn(NOTE_CLASS, 'text-center')}>{t.rich('missingEarlier', SENTENCE_LINKS)}</p>}
              </div>
            </Fold>
          </section>
          {release.published ? (
            <div className={cn(COLUMN, 'md:pt-28', phone.first)}>
              <NextSteps platform={isHandheld ? 'handheld' : stepsFor} />
            </div>
          ) : null}
          <div className={cn(COLUMN, 'md:pt-28', phone.rest)}>
            <Differences told={release.published && !isHandheld ? stepsFor : null} />
            <FileCheckSection release={release} visitorShell={visitor === 'linux-arm' ? 'linux' : (thisComputer ?? 'mac')} />
          </div>
          <p className={phone.only}>{t('free')}</p>
        </div>
        <PhoneDock testId="download-dock">
          <OwnFile release={release} thisComputer={thisComputer} noFile={null} testId="download-dock" needsId={NEEDS_ID} isAlone />
        </PhoneDock>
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
    <p data-testid="download-release" className={cn(NOTE_CLASS, 'text-left md:mt-3 md:text-center')}>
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
