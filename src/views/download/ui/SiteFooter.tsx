import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { PAGE_COLUMN, PAGE_GUTTER } from '@/shared/lib/public-pages/gateway-frame';
import { GatewayReadingLinks } from '@/widgets/gateway-chrome';
import { Link } from '@/shared/ui/routing/link';
import { controlClass } from '@/shared/ui/control-class';
import { AtlasSymbol } from '@/shared/ui/marks/brand-mark';
import { MotionToggle } from '@/shared/ui/controls/motion-toggle';

const THIRD_PARTY_LICENSES_HREF = '/third-party-licenses.txt';
const FOOTER_LINK_CLASS = cn(controlClass({ shape: 'link', tone: 'secondary', hoverInk: 'strong' }), 'touch-hit-expand');

/** The site pages' footer; a page whose loops need a visible pause passes the toggle's labels. */
export function SiteFooter({ motionLabels }: { motionLabels?: { pause: string; play: string } }) {
  const tFooter = useTranslations('footer');
  return (
    <div
      data-testid="download-bottom-band"
      className={cn(
        PAGE_GUTTER,
        'mt-16 sm:mt-24',
        'shrink-0 pb-[max(var(--page-bottom-breath),env(safe-area-inset-bottom))]',
      )}
    >
      <div className={cn(PAGE_COLUMN, '@container')}>
        <footer className="border-t border-[color:var(--color-divider)] pt-8 text-label leading-label text-[color:var(--color-text-secondary)]">
          <GatewayReadingLinks className="mb-6" />
          <div className="grid min-w-0 gap-x-12 gap-y-6 @min-[52rem]:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
            <div className="min-w-0">
              <p className="flex items-center gap-2.5 text-body leading-body font-[var(--font-weight-signature)] text-[color:var(--color-text-secondary)]">
                <AtlasSymbol size={20} alt="" aria-hidden="true" className="size-5 shrink-0" />
                Ontology Atlas
              </p>
              {/* Nominative use; marks follow the stricter rule in docs/features/agents.md. */}
              <p className="mt-3 max-w-[var(--measure-prose)] break-keep">{tFooter('trademarks')}</p>
            </div>
            <div className="flex min-w-0 flex-col items-start gap-3">
              <p className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[color:var(--color-text-tertiary)]">
                <span>{tFooter('license')}</span>
                <span aria-hidden className="text-[color:var(--color-text-quaternary)]">
                  ·
                </span>
                <a
                  href={THIRD_PARTY_LICENSES_HREF}
                  data-testid="download-footer-third-party-licenses"
                  className={FOOTER_LINK_CLASS}
                >
                  {tFooter('thirdPartyLicenses')}
                </a>
                <span aria-hidden className="text-[color:var(--color-text-quaternary)]">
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
                <span aria-hidden className="text-[color:var(--color-text-quaternary)]">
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
              {motionLabels ? (
                <MotionToggle labels={motionLabels} testId="gateway-footer-motion-toggle" className="touch-hit-expand gap-1.5" />
              ) : null}
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
