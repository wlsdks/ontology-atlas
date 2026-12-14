import { useLocale, useTranslations } from 'use-intl';
import { Link } from '@/shared/ui/routing/link';
import { controlClass } from '@/shared/ui/control-class';
import { HERO_PICTURES, heroMotionFacts, heroPictureSrc } from '../../model/gateway-screens';
import { type MacosReleaseAsset, type WindowsReleaseAsset } from '../../lib/release/release-state';
import { DownloadActions } from '../release/DownloadActions';
import { TrustLine } from '../release/TrustLine';
import { HeroMotion } from './HeroMotion';

const { narrow: NARROW } = HERO_PICTURES;
const LINK = controlClass({ shape: 'link', tone: 'accent', className: 'touch-hit-expand w-fit text-body leading-body' });

/**
 * The first screen: the claim on the left and the download beside it, then one window of the app on
 * this repository playing what happens after a commit (`HeroMotion`), three steps over it, the
 * sample map's link at their end when a file leads the download. From `md`
 * the window is the page column, 1040px at 1440, so the app's words stay legible; a phone gets the
 * open panel's cut at 1:1 instead, still. A picture that fails keeps its frame and shows its alt.
 */
export function HeroSection({
  primaryAsset,
  windowsInstaller,
  windowsPrimary,
  linuxPrimary,
  fileWins,
  handheld,
}: {
  primaryAsset: MacosReleaseAsset | null;
  windowsInstaller: WindowsReleaseAsset | null;
  windowsPrimary: boolean;
  linuxPrimary: boolean;
  fileWins: boolean;
  handheld: boolean;
}) {
  const t = useTranslations('download');
  const locale = useLocale();

  return (
    <section data-testid="gateway-hero" id="top" className="relative flex w-full flex-col">
      <div className="overview-hero-head">
        <h1 className="overview-hero-title min-w-0 break-keep font-[var(--font-weight-signature)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]">
          {/* One sentence stored as two lines; each line is its own row in every language. */}
          <span className="block">{t('hero.titleLine1')}</span> <span className="block">{t('hero.titleLine2')}</span>
        </h1>
        <p
          data-testid="gateway-hero-lead"
          className="overview-hero-lead min-w-0 max-w-[40rem] break-keep [text-wrap:pretty] text-title leading-title text-[color:var(--color-text-secondary)]"
        >
          {t('hero.lead')}
        </p>

        <div data-testid="gateway-hero-bar" className="overview-hero-download flex min-w-0 flex-col gap-3">
          <DownloadActions
            scope="hero"
            stacked
            fileWins={fileWins}
            primaryAsset={primaryAsset}
            windowsInstaller={windowsInstaller}
            windowsPrimary={windowsPrimary}
            linuxPrimary={linuxPrimary}
            trailing={
              <Link to="/$locale/download/" data-testid="gateway-hero-all-files" className={LINK}>
                {t('heroAllFiles')}
              </Link>
            }
          />
          <TrustLine
            testId="gateway-hero-trust"
            className="[text-wrap:pretty]"
            windowsPrimary={windowsPrimary}
            linuxPrimary={linuxPrimary}
            handheld={handheld}
          />
        </div>
      </div>

      <figure data-testid="gateway-hero-window" className="overview-hero-window mx-auto">
        <div className="max-md:hidden">
          <HeroMotion
            facts={heroMotionFacts(locale)}
            mapSrc={heroPictureSrc('map', locale)}
            openSrc={heroPictureSrc('window', locale)}
            alt={t('hero.window.alt')}
            aside={
              fileWins ? (
                <Link to="/$locale/sample/" data-testid="gateway-hero-web-cta" className={LINK}>
                  {t('sampleCta')}
                </Link>
              ) : null
            }
          />
        </div>
        <div
          data-testid="gateway-hero-picture"
          className="overview-hero-picture overflow-hidden rounded-[var(--radius-panel)] border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] md:hidden"
        >
          <img
            data-testid="gateway-hero-picture-narrow"
            src={heroPictureSrc('narrow', locale)}
            width={NARROW.width}
            height={NARROW.height}
            alt={t('hero.window.narrowAlt')}
            loading="lazy"
            decoding="async"
            className="block h-full w-full break-keep p-0 text-body leading-body text-[color:var(--color-text-tertiary)]"
          />
        </div>
        <figcaption className="mt-2 break-keep text-label leading-label text-[color:var(--color-text-tertiary)]">
          {t('hero.window.caption')}
        </figcaption>
      </figure>
    </section>
  );
}
