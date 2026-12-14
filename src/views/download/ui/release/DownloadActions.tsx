import type { ReactNode } from 'react';
import { Download } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { Link } from '@/shared/ui/routing/link';
import { GITHUB_REPO_URL } from '@/shared/config/site/social-links';
import { cn } from '@/shared/lib/cn';
import { buttonVariants } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { GithubMark } from '@/shared/ui/marks/service-marks/github-mark';
import { formatAssetSize, type MacosReleaseAsset, type WindowsReleaseAsset } from '../../lib/release/release-state';

/**
 * The CTA wraps below `sm`: its longest label overflows 320px, and neither "unsigned" nor the
 * file's name may be cut (`.claude/rules/surfaces.md`). Left-aligned, or a two-line wrap splits
 * the icon from the text.
 */
const HERO_CTA_WRAP = 'min-w-0 whitespace-normal text-left sm:whitespace-nowrap';

const TEST_IDS = {
  hero: {
    cta: 'gateway-hero-cta',
    mac: 'gateway-hero-mac',
    windows: 'gateway-hero-windows',
    linux: 'gateway-hero-linux',
    github: 'gateway-hero-github',
  },
  closing: {
    cta: 'gateway-closing-cta',
    mac: 'gateway-closing-mac',
    windows: 'gateway-closing-windows',
    linux: 'gateway-closing-linux',
    github: 'gateway-closing-github',
  },
} as const;

/**
 * The sample map is the download page's second way in; a link to its page, which loads when it is
 * followed. Each caller writes the address beside its test id, where the map-destination contract
 * reads the pair.
 */
function SampleLink({
  to,
  className,
  children,
  'data-testid': testId,
}: {
  to: '/$locale/sample/';
  className: string;
  children: ReactNode;
  'data-testid': string;
}) {
  return (
    <Link to={to} data-testid={testId} className={className}>
      {children}
    </Link>
  );
}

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
 * is not pressed. Without a file for this computer, the sample map leads and the source follows.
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
  const outlined = cn(buttonVariants({ variant: 'outline', size: 'lg' }), 'px-4 sm:px-5', HERO_CTA_WRAP);
  const filled = cn(buttonVariants({ size: 'lg' }), HERO_CTA_WRAP);

  const macLink = primaryAsset ? (
    <a
      key="mac"
      href={primaryAsset.downloadUrl}
      data-testid={macFilled ? id.cta : id.mac}
      className={macFilled ? filled : outlined}
    >
      <Download size={ICON_SIZE.lg} aria-hidden />
      {t('primaryCtaPublished')}
      <AssetSize bytes={primaryAsset.sizeBytes} onFill={macFilled} />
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
        <>
          {t('windowsDownloadCta')}
          <AssetSize bytes={windowsInstaller.sizeBytes} onFill />
        </>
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
          <SampleLink key="sample" to="/$locale/sample/" data-testid={id.cta} className={filled}>
            {t('sampleCta')}
          </SampleLink>,
          <a
            key="github"
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noreferrer noopener"
            data-testid={id.github}
            className={outlined}
          >
            <GithubMark />
            {t('githubCta')}
          </a>,
        ]
  ).filter(Boolean);
  return <div className={cn('flex flex-wrap items-center gap-3', ACTIONS_STACK, className)}>{items}</div>;
}

/**
 * Hidden below `sm`, where it clipped the button and a phone cannot install the file anyway.
 * On a filled button it takes the label's ink: the engraved face drops to 1.41:1 on indigo.
 */
function AssetSize({ bytes, onFill = false }: { bytes: number; onFill?: boolean }) {
  return (
    <span
      className={cn(
        'hidden font-mono text-label leading-label sm:inline',
        // The label's exact token, unweakened: any step down falls below AA on filled indigo.
        onFill
          ? 'text-[color:var(--color-text-on-accent)]'
          : 'text-[color:var(--engraved-numeral-face)] [text-shadow:var(--engraved-numeral-text-shadow)]',
      )}
    >
      {formatAssetSize(bytes)}
    </span>
  );
}
