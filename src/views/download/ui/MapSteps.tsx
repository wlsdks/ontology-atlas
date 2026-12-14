import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { PAGE_COLUMN, PAGE_GUTTER } from '@/shared/lib/public-pages/gateway-frame';

const STEPS = ['folder', 'agent', 'commit'] as const;

/** Where the map comes from, the question the pictures leave open: three steps, in words only. */
export function MapSteps() {
  const t = useTranslations('download.steps');
  return (
    <section id="steps" data-testid="gateway-steps" aria-labelledby="gateway-steps-title" className={cn(PAGE_GUTTER, 'overview-section w-full scroll-mt-24')}>
      <div className={cn(PAGE_COLUMN, 'min-w-0')}>
        <h2 id="gateway-steps-title" className="overview-heading break-keep">{t('title')}</h2>
        <ol className="mt-8 grid min-w-0 gap-x-10 gap-y-8 md:grid-cols-3">
          {STEPS.map((step, index) => (
            <li key={step} className="min-w-0 border-t border-[color:var(--color-border-strong)] pt-4">
              <p aria-hidden className="font-mono text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)]">{index + 1}</p>
              <h3 className="mt-2 break-keep text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t(`${step}.title`)}</h3>
              <p className="mt-1.5 break-keep [text-wrap:pretty] text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{t(`${step}.body`)}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
