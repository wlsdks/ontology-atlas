import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { GatewayNav } from '@/widgets/gateway-chrome';
import { chooseDownload } from '../lib/release/download-choice';
import { filesFor, RELEASE_FILES } from '../lib/release/release-files';
import { isMacosReleasePublished, macosAssetFor, windowsAsset } from '../lib/release/release-state';
import { useVisitorDesktopPlatform } from '../lib/release/visitor-platform';
import { useStageGraph } from '../lib/use-stage-graph';
import { SectionRankContext } from '../model/section-rank';
import { BuildWithMoru } from './build-with-moru/BuildWithMoru';
import { ClosingSection } from './ClosingSection';
import { FaqSection } from './FaqSection';
import { HarnessFilm } from './film/HarnessFilm';
import { DemoSection } from './demo/DemoSection';
import { HeroSection } from './hero/HeroSection';
import { OpenSourceSection } from './OpenSourceSection';
import { ScreensSection } from './ScreensSection';
import { SiteFooter } from './SiteFooter';
import { StartSection } from './StartSection';

/**
 * A run of sections read as one chapter: the wide gap above it, the first section titled at the
 * chapter step and the rest at the block step (`SectionRankContext`).
 */
function Chapter({ opener, children }: { opener: ReactNode; children?: ReactNode }) {
  return (
    <div className="gateway-chapter flex min-w-0 flex-col">
      {opener}
      <SectionRankContext.Provider value="block">{children}</SectionRankContext.Provider>
    </div>
  );
}

/**
 * Serves /overview: the first screen names the one folder both kinds of user keep and offers the
 * download, with a door and a real capture for each kind; then the app at work, then how to start
 * and why to trust it. Content is in the prerendered HTML, so the page reads with scripts off, and
 * nothing on it moves until the visitor acts or a section plays.
 */
export function DownloadPage() {
  const tMotion = useTranslations('download.motion');
  const motionLabels = { pause: tMotion('pause'), play: tMotion('play') };
  const published = isMacosReleasePublished();
  const primaryAsset = published ? macosAssetFor('aarch64') : null;
  const graph = useStageGraph();
  /** Decided once for the CTA, trust line and facts strip, or they disagree. */
  const visitorPlatform = useVisitorDesktopPlatform();
  const windowsInstaller = windowsAsset();
  const linuxAvailable = filesFor(RELEASE_FILES, 'linux').length > 0;
  const { windowsPrimary, linuxPrimary, fileWins } = chooseDownload({
    published,
    primaryAsset,
    windowsInstaller,
    linuxAvailable,
    visitorPlatform,
  });
  /** No file of this release is for this computer, so the page states no installer facts for it. */
  const noFileHere = visitorPlatform === 'handheld' || ((visitorPlatform === 'linux' || visitorPlatform === 'linux-arm') && !linuxPrimary);

  return (
    <div className="gateway-page relative flex min-h-full w-full flex-col">
      <GatewayNav />

      <main id="main" tabIndex={-1} className="relative flex min-w-0 flex-1 flex-col">
        <HeroSection
          published={published}
          primaryAsset={primaryAsset}
          windowsInstaller={windowsInstaller}
          windowsPrimary={windowsPrimary}
          linuxPrimary={linuxPrimary}
          fileWins={fileWins}
          handheld={noFileHere}
        />
        <Chapter opener={<DemoSection motionLabels={motionLabels} />}>
          <BuildWithMoru handheld={visitorPlatform === 'handheld'} />
          <HarnessFilm />
          <ScreensSection />
        </Chapter>
        <Chapter opener={<StartSection />}>
          <OpenSourceSection />
          <FaqSection />
        </Chapter>
        <Chapter
          opener={
            <ClosingSection
              graph={graph}
              published={published}
              primaryAsset={primaryAsset}
              windowsInstaller={windowsInstaller}
              windowsPrimary={windowsPrimary}
              linuxPrimary={linuxPrimary}
              fileWins={fileWins}
              handheld={noFileHere}
            />
          }
        />

        <SiteFooter motionLabels={motionLabels} />
      </main>
    </div>
  );
}
