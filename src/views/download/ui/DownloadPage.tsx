import { cn } from '@/shared/lib/cn';
import { PAGE_COLUMN, PAGE_GUTTER } from '@/shared/lib/public-pages/gateway-frame';
import { GatewayNav } from '@/widgets/gateway-chrome';
import { chooseDownload } from '../lib/release/download-choice';
import { filesFor, RELEASE_FILES } from '../lib/release/release-files';
import { isMacosReleasePublished, macosAssetFor, windowsAsset } from '../lib/release/release-state';
import { useVisitorDesktopPlatform } from '../lib/release/visitor-platform';
import { ClosingSection } from './ClosingSection';
import { LeavesSection } from './LeavesSection';
import { SiteFooter } from './SiteFooter';
import { TeachSection } from './overview/OtherTasks';
import { ReportSection } from './overview/ReportSection';
import { TaskBench } from './overview/TaskBench';

/**
 * Serves /overview: a finished task and the report of what it left out, under the download; then the
 * app's list of four example tasks beside each of them, the waiting one answered on the page; teaching
 * it an organization's work; what leaves the computer; the download once more. Content is in the
 * prerendered HTML, so the page reads with scripts off.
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
  const noFileHere = visitorPlatform === 'handheld' || visitorPlatform === 'unknown' || ((visitorPlatform === 'linux' || visitorPlatform === 'linux-arm') && !linuxPrimary);
  const download = { primaryAsset, windowsInstaller, windowsPrimary, linuxPrimary, linuxAvailable, fileWins };

  return (
    <div className="gateway-page relative flex min-h-full w-full flex-col">
      <GatewayNav />

      <main id="main" tabIndex={-1} className="relative flex min-w-0 flex-1 flex-col">
        <ReportSection {...download} handheld={noFileHere} />
        <TaskBench />
        <div className={PAGE_GUTTER}>
          <div className={cn(PAGE_COLUMN, 'overview-after')}>
            <TeachSection />
            <LeavesSection />
            <ClosingSection {...download} />
          </div>
        </div>
        <SiteFooter />
      </main>
    </div>
  );
}
