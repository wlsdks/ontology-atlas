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
import { ModeDoors } from './ModeDoors';

/** The headline is one sentence stored as two lines; Japanese and Chinese join them without a space. */
const JOINS_WITHOUT_SPACE = new Set(['ja', 'zh']);

/**
 * The first screen names the developer's moment after an agent's change and offers the download,
 * then the Codebase section and, lower, the organization folder, each with a real capture. Its first
 * frame is its final frame: nothing here moves. Every branch keeps all four destinations reachable; `TrustLine` alone states
 * what checked this visitor's file.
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
  const joinsWithoutSpace = JOINS_WITHOUT_SPACE.has(useLocale());

  return (
    <section data-testid="gateway-hero" className={cn(PAGE_GUTTER, 'relative flex w-full flex-col')}>
      <div className={cn(PAGE_COLUMN, 'gateway-hero-grid min-w-0')}>
        <div className="min-w-0">
          <h1 className="break-keep [text-wrap:balance] text-hero-lg md:text-hero-xl font-[var(--font-weight-signature)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]">
            {joinsWithoutSpace ? (
              // Japanese and Chinese break between any two characters; each line starts its own row so the
              // break falls after the first line's comma, never a particle short of it.
              <>
                <span className="block">{t('hero.titleLine1')}</span>
                <span className="block">{t('hero.titleLine2')}</span>
              </>
            ) : (
              `${t('hero.titleLine1')} ${t('hero.titleLine2')}`
            )}
          </h1>
          <p className="mt-5 max-w-[var(--measure-prose)] break-keep [text-wrap:pretty] text-title leading-title text-[color:var(--color-text-secondary)]">
            {t('hero.lead')}
          </p>
          <p
            data-testid="gateway-hero-network"
            className="mt-3 max-w-[var(--measure-prose)] break-keep [text-wrap:pretty] text-body-lg leading-body-lg text-[color:var(--color-text-tertiary)]"
          >
            {t('hero.network')}
          </p>
        </div>

        <div className="min-w-0">
          <DownloadActions
            scope="hero"
            fileWins={fileWins}
            primaryAsset={primaryAsset}
            windowsInstaller={windowsInstaller}
            windowsPrimary={heroWindowsPrimary}
            linuxPrimary={linuxPrimary}
          />

          <TrustLine
            testId="gateway-hero-trust"
            className="mt-5"
            windowsPrimary={heroWindowsPrimary}
            linuxPrimary={linuxPrimary}
            handheld={handheld}
          />
          <Link
            to="/$locale/download/"
            data-testid="gateway-hero-all-files"
            className={controlClass({ shape: 'link', size: 'lg', tone: 'accent', className: 'touch-hit-expand mt-2 w-fit' })}
          >
            {t('heroAllFiles')}
          </Link>

          <OtherComputers className="mt-3" />
        </div>
      </div>

      <ModeDoors />

      <FactsStrip
        className="gateway-facts mt-[var(--gateway-block-gap)]"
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
