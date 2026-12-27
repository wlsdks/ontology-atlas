import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { PAGE_COLUMN, PAGE_GUTTER } from '@/shared/lib/public-pages/gateway-frame';

import { DownloadActions, type DownloadChoiceProps } from '../release/DownloadActions';
import { TrustLine } from '../release/TrustLine';
import { Piece } from './Piece';

/**
 * The first screen: what the agent said when it stopped, beside the report it wrote of what it left
 * out, each half of the headline over its own piece. A phone reads the same in one column. The
 * example's finished task is this one, so its row in the list leads here.
 */
export function ReportSection({ handheld, ...download }: DownloadChoiceProps & { handheld: boolean }) {
  const t = useTranslations('download.hero');

  return (
    <section id="ship" data-testid="gateway-hero" className={cn(PAGE_GUTTER, 'w-full scroll-mt-28')}>
      <div className={cn(PAGE_COLUMN, 'overview-report')}>
        <p className="overview-report-category text-title leading-title text-[color:var(--color-text-secondary)]">{t('category')}</p>
        <p className="overview-report-example overview-report-right text-body leading-title text-[color:var(--color-text-secondary)]">{t('example')}</p>
        <h1 className="contents">
          <span className="overview-claim overview-report-said-line">{t('titleLine1')}</span>{' '}
          <span className="overview-claim overview-report-left-line overview-report-right">{t('titleLine2')}</span>
        </h1>
        <Piece
          name="work-said"
          narrow="work-said-narrow"
          wideFrom="tablet"
          alt={t('saidAlt')}
          eager
          className="overview-report-said"
          testId="gateway-said"
        />
        <Piece name="work-left-out" alt={t('leftOutAlt')} eager className="overview-report-left" testId="gateway-left-out" />
        <div data-testid="gateway-hero-bar" className="overview-report-download min-w-0">
          <DownloadActions scope="hero" {...download} />
          <TrustLine
            testId="gateway-hero-trust"
            className="mt-3 [text-wrap:pretty]"
            windowsPrimary={download.windowsPrimary}
            linuxPrimary={download.linuxPrimary}
            handheld={handheld}
          />
        </div>
        <p data-testid="gateway-hero-lead" className="overview-prose overview-report-lead overview-report-right">{t('lead')}</p>
      </div>
    </section>
  );
}
