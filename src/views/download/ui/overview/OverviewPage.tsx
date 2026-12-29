import { useLocale, useTranslations } from 'use-intl';
import { GatewayNav } from '@/widgets/gateway-chrome';
import { cn } from '@/shared/lib/cn';
import { oldestSystem } from '../../lib/release/release-facts';
import { filesFor, RELEASE_FILES, type ReleaseFiles } from '../../lib/release/release-files';
import { noFileReason, useVisitorDesktopPlatform, visitorCardPlatform } from '../../lib/release/visitor-platform';
import { OwnFile, type OwnFileProps } from '../files/OwnFile';
import { SiteFooter } from '../SiteFooter';
import { AppPicture } from './AppPicture';
import { AroundSection } from './AroundSection';
import { LastSection } from './LastSection';
import styles from './overview.module.css';
import { pictureFile, pictureSize } from './pictures';
import { PlaceLabel } from './PlaceLabel';
import { PlacesSection } from './PlacesSection';
import { SamePartSection } from './SamePartSection';
import { CLAIM_CLASS } from './text-class';

const TITLE_ID = 'overview-start-title';
const NEEDS_ID = 'overview-hero-needs';

/**
 * Serves /overview in pictures of the app itself: the Work window whole, the part of the map two tasks
 * both changed, every place of the app beside its own rail, what stands outside the rail, what leaves the
 * computer, and the file once more. Every word and picture stands in the prerendered HTML.
 */
export function OverviewPage({ release = RELEASE_FILES }: { release?: ReleaseFiles }) {
  const visitor = useVisitorDesktopPlatform();
  const thisComputer = visitorCardPlatform(visitor);
  const file = thisComputer && filesFor(release, thisComputer).length > 0 ? thisComputer : null;
  const download = { release, thisComputer, noFile: noFileReason(visitor) } as const;

  return (
    <div className={`${styles.page} relative flex min-h-full w-full flex-col`}>
      <GatewayNav overPicture />
      <main id="main" tabIndex={-1} className="flex min-w-0 flex-1 flex-col overflow-x-clip">
        <FirstSection {...download} onWindows={file === 'windows'} />
        <SamePartSection />
        <PlacesSection />
        <AroundSection />
        <LastSection {...download} file={file} />
        <SiteFooter />
      </main>
    </div>
  );
}

/** The claim, the visitor's own file, and the Work window with one task that ends before their eyes. */
function FirstSection({ onWindows, ...download }: Pick<OwnFileProps, 'release' | 'thisComputer' | 'noFile'> & { onWindows: boolean }) {
  const t = useTranslations('overview.first');
  const tFiles = useTranslations('download.files');
  const locale = useLocale();
  return (
    <section aria-labelledby={TITLE_ID} data-testid="overview-start" className={cn(styles.part, styles.first)}>
      <div className={cn(styles.told, styles.loud)}>
        <p className={styles.eye}>{t('eye')}</p>
        <h1 id={TITLE_ID} className={CLAIM_CLASS}>
          <span className="block">{t('head1')}</span> <span className="block">{t('head2')}</span>
        </h1>
        <OwnFile {...download} testId="overview-hero" needsId={onWindows ? NEEDS_ID : undefined} />
        {onWindows ? (
          <p id={NEEDS_ID} data-testid="overview-hero-needs" className={cn(styles.foot, styles.needs)}>
            {tFiles('needs.windows', { min: oldestSystem('windows') })}
          </p>
        ) : null}
      </div>
      <figure className={styles.window}>
        <div data-testid="overview-window" className="relative">
          <AppPicture first wide="work" phone="work-list" alt={t('windowAlt')} />
          {/* The task still running, which gives way to the finished one once. */}
          <img src={pictureFile('work-was', locale)} {...pictureSize('work-was')} alt="" loading="lazy" className={styles.was} />
        </div>
        <AppPicture phone="work-says" alt={t('reportAlt')} />
        <figcaption>
          <PlaceLabel id="workStatus" />
          <p className={styles.line}>{t('line')}</p>
          <p className={styles.foot}>{t('foot')}</p>
        </figcaption>
      </figure>
    </section>
  );
}
