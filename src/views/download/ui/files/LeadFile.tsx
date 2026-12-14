import type { ReactNode } from 'react';
import { Download } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { Link } from '@/shared/ui/routing/link';
import { cn } from '@/shared/lib/cn';
import { buttonVariants } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { filesFor, PLATFORM_NAME, type ReleaseFile, type ReleaseFiles, type SitePlatform } from '../../lib/release/release-files';
import { formatAssetSize } from '../../lib/release/release-state';
import type { VisitorDesktopPlatform } from '../../lib/release/visitor-platform';
import { NotInRelease } from './NotInRelease';
import { FILE_CTA, PLATFORM_NOTES, useRequirement } from './platform-facts';

const REQUIRES_CLASS = 'text-body-lg leading-body-lg text-[color:var(--color-text-primary)] [text-wrap:pretty]';
const NOTE_CLASS = 'break-keep text-body-lg leading-body-lg text-[color:var(--color-text-secondary)] [text-wrap:pretty]';
const LINUX_HINT = { deb: 'linuxDebHint', rpm: 'linuxRpmHint', appimage: 'linuxAppImageHint' } as const;

/**
 * The one thing to press on this page: the file for the visitor's system with what it needs and what
 * opening it does, or the sample map where no file runs. The words name the system and never claim to
 * know the computer, so a wrong guess is readable; the list below holds every file either way. Linux
 * gets three equal buttons, because a user agent cannot name the distribution.
 */
export function LeadFile({ release, visitor }: { release: ReleaseFiles; visitor: VisitorDesktopPlatform }) {
  const t = useTranslations('download.files');
  const tDownload = useTranslations('download');
  const requirement = useRequirement();
  const system: SitePlatform | null = visitor === 'handheld' ? null : visitor === 'linux-arm' ? 'linux' : visitor;
  const files = system && release.published ? filesFor(release, system) : [];

  if (visitor === 'handheld') return <SampleLead>{t('handheld')}</SampleLead>;
  if (!release.published) return <SampleLead />;
  if (system && files.length === 0) {
    return (
      <SampleLead>
        <NotInRelease tag={release.tag} platform={PLATFORM_NAME[system]} testId="download-lead-missing" className={NOTE_CLASS} />
      </SampleLead>
    );
  }
  if (visitor === 'linux-arm') return <SampleLead>{t('linuxArm')}</SampleLead>;

  if (visitor === 'linux') {
    return (
      <LeadBlock>
        <div className="flex flex-col gap-2">
          {files.map((file) => (
            <LeadButton key={file.fileName} file={file} filled={false}>
              <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                <span>{t(FILE_CTA[file.format])}</span>
                <span className="text-body leading-body font-normal text-[color:var(--color-text-tertiary)]">{t(LINUX_HINT[file.format as keyof typeof LINUX_HINT])}</span>
              </span>
            </LeadButton>
          ))}
        </div>
        <p className={REQUIRES_CLASS}>{requirement('linux')}</p>
      </LeadBlock>
    );
  }

  return (
    <LeadBlock>
      <LeadButton file={files[0]!} filled>
        {tDownload(visitor === 'mac' ? 'primaryCtaPublished' : 'windowsDownloadCta')}
      </LeadButton>
      <div className="flex flex-col gap-1.5">
        <p className={REQUIRES_CLASS}>{requirement(visitor)}</p>
        <p className={NOTE_CLASS}>{t(PLATFORM_NOTES[visitor].opening)}</p>
      </div>
    </LeadBlock>
  );
}

function LeadBlock({ children }: { children: ReactNode }) {
  return (
    <div data-testid="download-lead" className="mt-7 flex min-w-0 flex-col gap-4">
      {children}
    </div>
  );
}

/** No file runs here, so the page's one filled control opens the sample map in the browser. */
function SampleLead({ children }: { children?: ReactNode }) {
  const tDownload = useTranslations('download');
  return (
    <LeadBlock>
      <Link to="/$locale/sample/" data-testid="download-lead-sample" className={cn(buttonVariants({ size: 'lg' }), 'min-h-11 w-full justify-center')}>
        {tDownload('sampleCta')}
      </Link>
      {typeof children === 'string' ? (
        <p data-testid="download-lead-note" className={NOTE_CLASS}>
          {children}
        </p>
      ) : (
        children
      )}
    </LeadBlock>
  );
}

function LeadButton({ file, filled, children }: { file: ReleaseFile; filled: boolean; children: ReactNode }) {
  return (
    <a
      href={file.downloadUrl}
      data-testid={`download-lead-${file.format}`}
      className={cn(
        buttonVariants(filled ? { size: 'lg' } : { variant: 'outline', size: 'lg' }),
        'h-auto min-h-11 w-full justify-start px-4 py-2 text-left whitespace-normal',
      )}
    >
      <Download size={ICON_SIZE.lg} aria-hidden className="shrink-0" />
      {children}
      <span
        className={cn(
          'ml-auto shrink-0 font-mono text-body leading-body',
          filled ? 'text-[color:var(--color-text-on-accent)]' : 'text-[color:var(--color-text-secondary)]',
        )}
      >
        {formatAssetSize(file.sizeBytes)}
      </span>
    </a>
  );
}
