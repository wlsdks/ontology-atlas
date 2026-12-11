import { useLocale, useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { GATEWAY_SCREEN_PIXELS, gatewayScreenSrc } from '../../model/gateway-screens';

/**
 * One capture of the app's map on this repository's own folder, framed on the open concept and its
 * panel so the panel's text stays readable; the frame's crop lives in `.gateway-hero-capture-frame`.
 * The picture loads eagerly: it is the first screen's subject, not a decoration below it.
 */
export function HeroCapture({ className }: { className?: string }) {
  const t = useTranslations('download.heroCapture');
  const locale = useLocale();

  return (
    <figure data-testid="gateway-hero-capture" className={cn('min-w-0', className)}>
      <div className="gateway-hero-capture-frame overflow-hidden rounded-[var(--radius-panel)] border border-[color:var(--color-border-soft)] bg-[color:var(--color-canvas)]">
        <img
          src={gatewayScreenSrc('map', locale)}
          width={GATEWAY_SCREEN_PIXELS.width / 2}
          height={GATEWAY_SCREEN_PIXELS.height / 2}
          alt={t('alt')}
          decoding="async"
          fetchPriority="high"
        />
      </div>
      <figcaption className="mt-3 max-w-[40rem] break-keep [text-wrap:pretty] text-body leading-body text-[color:var(--color-text-secondary)]">
        {t('caption')}
      </figcaption>
    </figure>
  );
}
