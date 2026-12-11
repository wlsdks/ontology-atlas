import { useLocale, useTranslations } from 'use-intl';
import { Link } from '@/shared/ui/routing/link';
import { cn } from '@/shared/lib/cn';
import { PAGE_COLUMN, PAGE_GUTTER } from '@/shared/lib/public-pages/gateway-frame';
import { controlClass } from '@/shared/ui/control-class';
import { type MacosReleaseAsset, type WindowsReleaseAsset } from '../../lib/release/release-state';
import { DownloadActions } from '../release/DownloadActions';
import { FactsStrip } from '../release/FactsStrip';
import { OtherComputers } from '../release/OtherComputers';
import { TrustLine } from '../release/TrustLine';
import { HeroCapture } from './HeroCapture';

const LOOP_BEATS = ['read', 'mark', 'decide'] as const;

/** The headline is one sentence stored as two lines; Japanese and Chinese join them without a space. */
const JOINS_WITHOUT_SPACE = new Set(['ja', 'zh']);

/**
 * The first screen says what Atlas is and offers the download, then the loop it keeps in three
 * beats, beside a real capture of the map. Its first frame is its final frame: nothing here moves on load. Every
 * branch keeps all four destinations reachable; `TrustLine` alone states Windows' unsigned status.
 */
export function HeroSection({
  published,
  primaryAsset,
  windowsInstaller,
  windowsPrimary: heroWindowsPrimary,
  linuxPrimary,
  fileWins,
  handheld,
}: {
  published: boolean;
  primaryAsset: MacosReleaseAsset | null;
  windowsInstaller: WindowsReleaseAsset | null;
  windowsPrimary: boolean;
  linuxPrimary: boolean;
  fileWins: boolean;
  handheld: boolean;
}) {
  const t = useTranslations('download');
  const headlineJoin = JOINS_WITHOUT_SPACE.has(useLocale()) ? '' : ' ';

  return (
    <section data-testid="gateway-hero" className={cn(PAGE_GUTTER, 'relative flex w-full flex-col')}>
      <div className={cn(PAGE_COLUMN, 'gateway-hero-grid min-w-0')}>
        <div className="min-w-0">
          <h1 className="break-keep [text-wrap:balance] text-hero-lg font-[var(--font-weight-signature)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]">
            {[t('heroTitleLine1'), t('heroTitleLine2')].join(headlineJoin)}
          </h1>
          <p className="mt-5 max-w-[40rem] break-keep [text-wrap:pretty] text-title leading-title text-[color:var(--color-text-secondary)]">
            {t('heroLead')}
          </p>

          <DownloadActions
            scope="hero"
            className="mt-8"
            fileWins={fileWins}
            primaryAsset={primaryAsset}
            windowsInstaller={windowsInstaller}
            windowsPrimary={heroWindowsPrimary}
            linuxPrimary={linuxPrimary}
          />

          <TrustLine testId="gateway-hero-trust" className="mt-5" windowsPrimary={heroWindowsPrimary} handheld={handheld} />
          <Link
            to="/$locale/download/"
            data-testid="gateway-hero-all-files"
            className={controlClass({ shape: 'link', size: 'lg', tone: 'accent', className: 'touch-hit-expand mt-2 w-fit' })}
          >
            {t('heroAllFiles')}
          </Link>

          <OtherComputers className="mt-3" />
        </div>

        <div className="min-w-0">
          <HeroCapture />
          <ol aria-label={t('loop.label')} className="mt-8 grid max-w-[40rem] gap-4">
            {LOOP_BEATS.map((beat, index) => (
              <li key={beat} data-testid={`gateway-hero-beat-${beat}`} className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-2">
                <span aria-hidden className="tabular-nums text-title leading-title text-[color:var(--color-text-tertiary)]">
                  {index + 1}
                </span>
                <p className="break-keep [text-wrap:pretty] text-title leading-title text-[color:var(--color-text-secondary)]">
                  <strong className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t(`loop.${beat}.title`)}</strong>{' '}
                  {t(`loop.${beat}.body`)}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <FactsStrip
        className="mt-12"
        published={published}
        primaryAsset={primaryAsset}
        windowsAsset={windowsInstaller}
        windowsPrimary={heroWindowsPrimary}
        sizeOnCta={fileWins}
        handheld={handheld}
      />
    </section>
  );
}
