import { GatewayNav } from '@/widgets/gateway-chrome';
import { chooseDownload } from '../lib/release/download-choice';
import { filesFor, RELEASE_FILES } from '../lib/release/release-files';
import { isMacosReleasePublished, macosAssetFor, windowsAsset } from '../lib/release/release-state';
import { useVisitorDesktopPlatform } from '../lib/release/visitor-platform';
import { ClosingSection } from './ClosingSection';
import { HeroSection } from './hero/HeroSection';
import { LeavesSection } from './LeavesSection';
import { LoopStage } from './LoopStage';
import { OrganizationRow } from './OrganizationRow';
import { SiteFooter } from './SiteFooter';

/**
 * Serves /overview: the headline over one real window of the app on this repository, the download
 * in its bar; then what happens after an agent commits, one capture swapped by the row pressed; the
 * organization folder; what leaves the computer; the download once more. Content is in the
 * prerendered HTML, so the page reads with scripts off, and nothing on it moves unless pressed.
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
  const download = { primaryAsset, windowsInstaller, windowsPrimary, linuxPrimary, fileWins };

  return (
    <div className="gateway-page relative flex min-h-full w-full flex-col">
      <GatewayNav />

      <main id="main" tabIndex={-1} className="relative flex min-w-0 flex-1 flex-col">
        <HeroSection {...download} handheld={noFileHere} />
        <LoopStage />
        <OrganizationRow />
        <LeavesSection />
        <ClosingSection {...download} />
        <SiteFooter />
      </main>
    </div>
  );
}
