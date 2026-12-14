import { GatewayNav } from '@/widgets/gateway-chrome';
import { chooseDownload } from '../lib/release/download-choice';
import { filesFor, RELEASE_FILES } from '../lib/release/release-files';
import { isMacosReleasePublished, macosAssetFor, windowsAsset } from '../lib/release/release-state';
import { useVisitorDesktopPlatform } from '../lib/release/visitor-platform';
import { ClosingSection } from './ClosingSection';
import { HeroSection } from './hero/HeroSection';
import { LeavesSection } from './LeavesSection';
import { MapSteps } from './MapSteps';
import { SiteFooter } from './SiteFooter';
import { OpenFeature } from './store/OpenFeature';

/**
 * Serves /overview: one commit of an example store as fourteen files and as the few features the
 * app marked for it, under the download; one of those features opened; where the map comes from;
 * what leaves the computer; the download once more. Content is in the prerendered HTML, so the page
 * reads with scripts off.
 */
export function DownloadPage() {
  const published = isMacosReleasePublished();
  const primaryAsset = published ? macosAssetFor('aarch64') : null;
  /** Decided once for the CTA and the trust line, or they disagree. */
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
  /** No file of this release is for this computer, so the trust line states no installer facts for it. */
  const noFileHere = visitorPlatform === 'handheld' || ((visitorPlatform === 'linux' || visitorPlatform === 'linux-arm') && !linuxPrimary);
  const download = { primaryAsset, windowsInstaller, windowsPrimary, linuxPrimary, linuxAvailable, fileWins };

  return (
    <div className="gateway-page relative flex min-h-full w-full flex-col">
      <GatewayNav />

      <main id="main" tabIndex={-1} className="relative flex min-w-0 flex-1 flex-col">
        <HeroSection {...download} handheld={noFileHere} />
        <OpenFeature />
        <MapSteps />
        <LeavesSection />
        <ClosingSection {...download} />
        <SiteFooter />
      </main>
    </div>
  );
}
