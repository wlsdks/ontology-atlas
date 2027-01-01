import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { PAGE_COLUMN, PAGE_GUTTER } from '@/shared/lib/public-pages/gateway-frame';
import { GatewayReadingLinks } from '@/widgets/gateway-chrome';
import { Link } from '@/shared/ui/routing/link';
import { controlClass } from '@/shared/ui/control-class';
import { AtlasSymbol } from '@/shared/ui/marks/brand-mark';

const THIRD_PARTY_LICENSES_HREF = '/third-party-licenses.txt';
const FOOTER_LINK_CLASS = cn(controlClass({ shape: 'link', tone: 'secondary', hoverInk: 'strong' }), 'touch-hit-expand max-md:min-h-11 max-md:w-fit max-md:text-body');

/** The site pages' footer. */
export function SiteFooter() {
  const tFooter = useTranslations('footer');
  return (
    <div
      data-testid="download-bottom-band"
      className={cn(
        PAGE_GUTTER,
        'mt-8 sm:mt-16 md:mt-24',
        'shrink-0 pb-[max(var(--page-bottom-breath),env(safe-area-inset-bottom))]',
      )}
    >
      <div className={cn(PAGE_COLUMN, '@container')}>
        <footer className="border-t border-[color:var(--color-divider)] pt-8 text-label leading-label max-md:text-body max-md:leading-body text-[color:var(--color-text-secondary)]">
          <GatewayReadingLinks className="mb-4" />
          <div className="grid min-w-0 gap-x-12 gap-y-6 @min-[52rem]:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
            <div className="flex min-w-0 flex-col items-start gap-3">
              <p className="flex items-center gap-2.5 text-body leading-body font-[var(--font-weight-signature)] text-[color:var(--color-text-secondary)]">
                <AtlasSymbol size={20} alt="" aria-hidden="true" className="size-5 shrink-0" />
                Ontology Atlas
              </p>
              <p className="flex flex-wrap items-center gap-x-3 gap-y-2 max-md:grid max-md:w-full max-md:grid-cols-2 max-md:gap-x-4 max-md:gap-y-0 text-[color:var(--color-text-tertiary)]">
                <span>{tFooter('license')}</span>
                <span aria-hidden className="text-[color:var(--color-text-quaternary)] max-md:hidden">
                  ·
                </span>
                <a
                  href={THIRD_PARTY_LICENSES_HREF}
                  data-testid="download-footer-third-party-licenses"
                  className={FOOTER_LINK_CLASS}
                >
                  {tFooter('thirdPartyLicenses')}
                </a>
                <span aria-hidden className="text-[color:var(--color-text-quaternary)] max-md:hidden">
                  ·
                </span>
                <Link
                  to="/$locale/guide/$segment/"
                  params={{ segment: 'code-signing' }}
                  data-testid="download-footer-code-signing"
                  className={FOOTER_LINK_CLASS}
                >
                  {tFooter('codeSigning')}
                </Link>
                <span aria-hidden className="text-[color:var(--color-text-quaternary)] max-md:hidden">
                  ·
                </span>
                <Link
                  to="/$locale/guide/$segment/"
                  params={{ segment: 'trust' }}
                  data-testid="download-footer-privacy"
                  className={FOOTER_LINK_CLASS}
                >
                  {tFooter('privacy')}
                </Link>
              </p>
              <p>{tFooter('stack')}</p>
            </div>
            {/* Nominative use; marks follow the stricter rule in docs/features/agents.md. */}
            <p className="min-w-0 max-w-[var(--measure-prose)] break-keep [text-wrap:pretty]">{tFooter('trademarks')}</p>
          </div>
        </footer>
      </div>
    </div>
  );
}
