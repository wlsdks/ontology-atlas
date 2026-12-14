import { useLocale, useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { PAGE_COLUMN, PAGE_GUTTER } from '@/shared/lib/public-pages/gateway-frame';
import { storeExample } from '../../model/gateway-screens';
import { DownloadActions, type DownloadChoiceProps } from '../release/DownloadActions';
import { TrustLine } from '../release/TrustLine';
import { StoreCommit } from '../store/StoreCommit';

/**
 * The first screen: the claim in the example's own numbers, the three files to download, and the
 * commit those numbers come from (`StoreCommit`). All of it ends above 900px at 1440, with the next
 * part's top in view; on a phone the buttons are on the first screen.
 */
export function HeroSection({ handheld, ...download }: DownloadChoiceProps & { handheld: boolean }) {
  const t = useTranslations('download');
  const { files, concepts } = storeExample(useLocale());

  return (
    <section data-testid="gateway-hero" id="top" className={cn(PAGE_GUTTER, 'w-full pt-8 md:pt-11')}>
      <div className={cn(PAGE_COLUMN, 'min-w-0')}>
        <h1 className="overview-hero-title min-w-0 break-keep font-[var(--font-weight-signature)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]">
          {/* One claim stored as two lines; each line is its own row in every language. */}
          <span className="block">{t('hero.titleLine1', { files: files.length })}</span>{' '}
          <span className="block">{t('hero.titleLine2', { features: concepts.length })}</span>
        </h1>
        <p
          data-testid="gateway-hero-lead"
          className="mt-3.5 max-w-[44rem] break-keep [text-wrap:pretty] text-title leading-title text-[color:var(--color-text-secondary)]"
        >
          {t('hero.lead')}
        </p>
        <div data-testid="gateway-hero-bar" className="mt-5 flex min-w-0 flex-col gap-3">
          <DownloadActions scope="hero" {...download} />
          <TrustLine
            testId="gateway-hero-trust"
            className="[text-wrap:pretty]"
            windowsPrimary={download.windowsPrimary}
            linuxPrimary={download.linuxPrimary}
            handheld={handheld}
          />
        </div>
        <div className="mt-6">
          <StoreCommit />
        </div>
      </div>
    </section>
  );
}
