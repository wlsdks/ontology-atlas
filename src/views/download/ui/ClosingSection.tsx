import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { PAGE_COLUMN, PAGE_GUTTER } from '@/shared/lib/public-pages/gateway-frame';
import type { MacosReleaseAsset, WindowsReleaseAsset } from '../lib/release/release-state';
import { DownloadActions } from './release/DownloadActions';

/** The page's end: one heading and the download once more. The trust line stays in the hero's bar alone. */
export function ClosingSection({
  primaryAsset,
  windowsInstaller,
  windowsPrimary,
  linuxPrimary,
  fileWins,
}: {
  primaryAsset: MacosReleaseAsset | null;
  windowsInstaller: WindowsReleaseAsset | null;
  windowsPrimary: boolean;
  linuxPrimary: boolean;
  fileWins: boolean;
}) {
  const t = useTranslations('download');
  return (
    <section
      data-testid="gateway-closing"
      aria-labelledby="gateway-closing-title"
      className={cn(PAGE_GUTTER, 'overview-section w-full')}
    >
      <div className={cn(PAGE_COLUMN, 'flex min-w-0 flex-wrap items-center justify-between gap-x-10 gap-y-6 border-t border-[color:var(--color-divider)] pt-12')}>
        <h2
          id="gateway-closing-title"
          className="break-keep [text-wrap:balance] text-display leading-display font-[var(--font-weight-strong)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]"
        >
          {t('closingTitle')}
        </h2>
        <DownloadActions
          scope="closing"
          fileWins={fileWins}
          primaryAsset={primaryAsset}
          windowsInstaller={windowsInstaller}
          windowsPrimary={windowsPrimary}
          linuxPrimary={linuxPrimary}
        />
      </div>
    </section>
  );
}
