import { useLocale, useTranslations } from 'use-intl';
import { Link } from '@/shared/ui/routing/link';
import { cn } from '@/shared/lib/cn';
import { controlClass } from '@/shared/ui/control-class';
import { HERO_PICTURES, heroPictureSrc } from '../../model/gateway-screens';
import { type MacosReleaseAsset, type WindowsReleaseAsset } from '../../lib/release/release-state';
import { DownloadActions } from '../release/DownloadActions';
import { TrustLine } from '../release/TrustLine';

const { window: WINDOW, narrow: NARROW } = HERO_PICTURES;
/** Tailwind's `md`, where the whole window replaces the panel's cut. */
const WIDE_MEDIA = '(width >= 48rem)';
const NARROW_MEDIA = '(width < 48rem)';

/** A picture that fails shows its alt in the frame it keeps, in the page's quiet ink. */
const PICTURE_CLASS = 'block h-full w-full break-keep p-0 text-body leading-body text-[color:var(--color-text-tertiary)]';

/**
 * The first screen: the two-line headline and its lead over one real capture of the app on this
 * repository, with the download in the window's bottom bar. Nothing moves. From `md` the capture is
 * the whole window, as wide as the first view lets the bar still end inside it, cropped rather than
 * shrunk below the column (`.overview-hero-window`); a phone gets the panel's cut at 1:1, so its
 * words render at the app's own size. Each is its own image with its own alt. The frame holds its
 * size, so a picture that fails keeps its place and shows its alt.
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
  const windowSrc = heroPictureSrc('window', locale);
  const narrowSrc = heroPictureSrc('narrow', locale);

  return (
    <section data-testid="gateway-hero" id="top" className="relative flex w-full flex-col">
      <div className="overview-hero-head">
        <h1 className="break-keep text-hero-lg font-[var(--font-weight-signature)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]">
          {/* One sentence stored as two lines; each line is its own row in every language. */}
          <span className="block">{t('hero.titleLine1')}</span> <span className="block">{t('hero.titleLine2')}</span>
        </h1>
        <p
          data-testid="gateway-hero-lead"
          className="mt-2.5 max-w-[44rem] break-keep [text-wrap:pretty] text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]"
        >
          {t('hero.lead')}
        </p>
      </div>

      <figure
        data-testid="gateway-hero-window"
        className="overview-hero-window mx-auto overflow-hidden rounded-[var(--radius-panel)] border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)]"
      >
        <div data-testid="gateway-hero-picture" className="overview-hero-picture">
          {/*
           * Each picture, where it is hidden, resolves to the file the other one shows, so a breakpoint
           * fetches one file, at high priority and not lazily, and the hidden image costs no request.
           */}
          <picture className="contents">
            <source media={NARROW_MEDIA} srcSet={narrowSrc} />
            <img
              data-testid="gateway-hero-picture-window"
              src={windowSrc}
              width={WINDOW.width}
              height={WINDOW.height}
              alt={t('hero.window.alt')}
              fetchPriority="high"
              decoding="async"
              className={cn(PICTURE_CLASS, 'max-md:hidden')}
            />
          </picture>
          <picture className="contents">
            <source media={WIDE_MEDIA} srcSet={windowSrc} />
            <img
              data-testid="gateway-hero-picture-narrow"
              src={narrowSrc}
              width={NARROW.width}
              height={NARROW.height}
              alt={t('hero.window.narrowAlt')}
              fetchPriority="high"
              decoding="async"
              className={cn(PICTURE_CLASS, 'md:hidden')}
            />
          </picture>
        </div>
        <figcaption
          data-testid="gateway-hero-bar"
          className="flex flex-col gap-y-1.5 border-t border-[color:var(--color-border-soft)] px-5 py-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <p className="break-keep text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-secondary)]">
              {t('hero.window.caption')}
            </p>
            <DownloadActions
              scope="hero"
              fileWins={fileWins}
              primaryAsset={primaryAsset}
              windowsInstaller={windowsInstaller}
              windowsPrimary={windowsPrimary}
              linuxPrimary={linuxPrimary}
            />
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
            <TrustLine
              testId="gateway-hero-trust"
              windowsPrimary={windowsPrimary}
              linuxPrimary={linuxPrimary}
              handheld={handheld}
            />
            <Link
              to="/$locale/download/"
              data-testid="gateway-hero-all-files"
              className={controlClass({ shape: 'link', tone: 'accent', className: 'touch-hit-expand w-fit text-body leading-body' })}
            >
              {t('heroAllFiles')}
            </Link>
          </div>
        </figcaption>
      </figure>
    </section>
  );
}
