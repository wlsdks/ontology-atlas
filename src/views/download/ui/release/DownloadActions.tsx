import { Download } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { Link } from '@/shared/ui/routing/link';
import { GITHUB_REPO_URL } from '@/shared/config/site/social-links';
import { cn } from '@/shared/lib/cn';
import { buttonVariants } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { GithubMark } from '@/shared/ui/marks/service-marks/github-mark';
import { type MacosReleaseAsset, type WindowsReleaseAsset } from '../../lib/release/release-state';

/**
 * The CTA wraps below `sm`: its longest label overflows 320px, and neither "unsigned" nor the
 * file's name may be cut (`.claude/rules/surfaces.md`). Left-aligned, or a two-line wrap splits
 * the icon from the text.
 */
const HERO_CTA_WRAP = 'min-w-0 whitespace-normal text-left sm:whitespace-nowrap';

/** Beside the filled button the other systems read as text; stacked, each keeps its edge. */
const TEXT_FROM_TABLET =
  'md:border-transparent md:bg-transparent md:px-2.5 md:shadow-none md:hover:bg-[color:var(--color-overlay-2)]';

const TEST_IDS = {
  hero: {
    cta: 'gateway-hero-cta',
    mac: 'gateway-hero-mac',
    windows: 'gateway-hero-windows',
    linux: 'gateway-hero-linux',
  },
  closing: {
    cta: 'gateway-closing-cta',
    mac: 'gateway-closing-mac',
    windows: 'gateway-closing-windows',
    linux: 'gateway-closing-linux',
  },
} as const;

const ACTIONS_STACK = 'max-sm:w-full max-sm:flex-col max-sm:items-stretch';

export interface DownloadChoiceProps {
  fileWins: boolean;
  primaryAsset: MacosReleaseAsset | null;
  windowsInstaller: WindowsReleaseAsset | null;
  windowsPrimary: boolean;
  linuxPrimary: boolean;
  linuxAvailable: boolean;
}

/**
 * Every system's file as a button in one row, the visitor's own filled: a button that is not seen
 * is not pressed. Without a file for this computer, the source leads.
 */
export function DownloadActions({
  scope,
  className,
  fileWins,
  primaryAsset,
  windowsInstaller,
  windowsPrimary,
  linuxPrimary,
  linuxAvailable,
}: DownloadChoiceProps & { scope: 'hero' | 'closing'; className?: string }) {
  const t = useTranslations('download');
  /** One filled control: Windows' installer, the Linux card, or else the DMG. */
  const macFilled = !windowsPrimary && !linuxPrimary;
  const id = TEST_IDS[scope];
  const outlined = cn(buttonVariants({ variant: 'outline', size: 'lg' }), 'px-4', TEXT_FROM_TABLET, HERO_CTA_WRAP);
  const filled = cn(buttonVariants({ size: 'lg' }), 'px-4', HERO_CTA_WRAP);

  const macLink = primaryAsset ? (
    <a
      key="mac"
      href={primaryAsset.downloadUrl}
      data-testid={macFilled ? id.cta : id.mac}
      className={macFilled ? filled : outlined}
    >
      <Download size={ICON_SIZE.lg} aria-hidden />
      {t('primaryCtaPublished')}
    </a>
  ) : null;
  /* As the outlined control the unsigned marker rides on the button: it is needed before downloading. */
  const windowsLink = windowsInstaller ? (
    <a
      key="windows"
      href={windowsInstaller.downloadUrl}
      data-testid={windowsPrimary ? id.cta : id.windows}
      className={windowsPrimary ? filled : outlined}
    >
      <Download size={ICON_SIZE.lg} aria-hidden />
      {windowsPrimary ? (
        t('windowsDownloadCta')
      ) : (
        <>
          {t('heroWindowsCta')}
          <span className="text-label leading-label text-[color:var(--color-text-tertiary)]">
            {t('windowsUnsignedShort')}
          </span>
        </>
      )}
    </a>
  ) : null;

  /* The three Linux files need a choice the hero cannot make, so it opens their card. */
  const linuxLink = linuxAvailable ? (
    <Link
      key="linux"
      to="/$locale/download/"
      hash="linux"
      data-testid={linuxPrimary ? id.cta : id.linux}
      className={linuxPrimary ? filled : outlined}
    >
      <Download size={ICON_SIZE.lg} aria-hidden />
      {t('heroLinuxCta')}
    </Link>
  ) : null;

  const items = (
    fileWins
      ? linuxPrimary ? [linuxLink, macLink, windowsLink] : windowsPrimary ? [windowsLink, macLink, linuxLink] : [macLink, windowsLink, linuxLink]
      : [
          <a
            key="github"
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noreferrer noopener"
            data-testid={id.cta}
            className={filled}
          >
            <GithubMark on="light" />
            {t('githubCta')}
          </a>,
        ]
  ).filter(Boolean);
  return <div className={cn('flex flex-wrap items-center gap-2', ACTIONS_STACK, className)}>{items}</div>;
}
