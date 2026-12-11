import { useTranslations } from 'use-intl';
import { GatewayNav } from '@/widgets/gateway-chrome';
import { chooseDownload } from '../lib/release/download-choice';
import { filesFor, RELEASE_FILES } from '../lib/release/release-files';
import { isMacosReleasePublished, macosAssetFor, windowsAsset } from '../lib/release/release-state';
import { useVisitorDesktopPlatform } from '../lib/release/visitor-platform';
import { useSectionPull } from '../lib/page-motion/use-section-pull';
import { useStageGraph } from '../lib/use-stage-graph';
import { BuildWithMoru } from './build-with-moru/BuildWithMoru';
import { ClosingSection } from './ClosingSection';
import { FaqSection } from './FaqSection';
import { FilmSection } from './film/FilmSection';
import { HarnessFilm } from './film/HarnessFilm';
import { GatewayFx } from './GatewayFx';
import { HeroSection } from './hero/HeroSection';
import { OpenSourceSection } from './OpenSourceSection';
import { ScreensSection } from './ScreensSection';
import { SiteFooter } from './SiteFooter';
import { StartSection } from './StartSection';

/**
 * Serves /overview: a hero on its own clock, then sections whose scroll entrances
 * (`animation-timeline: view()`) do not exist under reduced motion
 * (`tests/contract/motion/reduced-motion-equivalent.contract.test.ts`).
 */
export function DownloadPage() {
  const tMotion = useTranslations('download.motion');
  const motionLabels = { pause: tMotion('pause'), play: tMotion('play') };
  const published = isMacosReleasePublished();
  const primaryAsset = published ? macosAssetFor('aarch64') : null;
  const graph = useStageGraph();
  useSectionPull();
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
    <div className="gateway-fx-stage relative flex min-h-full w-full flex-col">
      <GatewayFx />
      <GatewayNav />

      <main id="main" tabIndex={-1} className="relative z-[1] flex min-w-0 flex-1 flex-col">
        <HeroSection
          published={published}
          primaryAsset={primaryAsset}
          windowsInstaller={windowsInstaller}
          windowsPrimary={windowsPrimary}
          linuxPrimary={linuxPrimary}
          fileWins={fileWins}
          handheld={noFileHere}
        />
        <FilmSection graph={graph} />
        <BuildWithMoru handheld={visitorPlatform === 'handheld'} />
        <HarnessFilm />
        <ScreensSection />
        <StartSection graph={graph} />
        <OpenSourceSection />
        <FaqSection />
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

        <SiteFooter motionLabels={motionLabels} />
      </main>
    </div>
  );
}
