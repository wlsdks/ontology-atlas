import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { ChartHolding } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { isLit, samePress } from '../../model/chart-press';
import { DIMMED, FADE, useChartPress } from './chart-press-context';
import { HoldGlyph } from './hold-glyph';
import { MARK } from './HoldingMarks';

/**
 * The tray: decisions nobody stands as deciding, systems nobody stands as owning, work nobody is
 * said to do, each a dotted mark by its short name under the count. One tab stop.
 */
export function HeldByNoOneTray({ holdings }: { holdings: readonly ChartHolding[] }) {
  const t = useTranslations('organization');
  const { light, press } = useChartPress();
  if (holdings.length === 0) return null;
  return (
    <div role="group" aria-label={t('chart.heldByNoOne')} data-chart-region="tray" data-testid="organization-chart-tray" className="flex min-w-0 gap-3">
      <p className="flex w-18 flex-none flex-col">
        <span className="text-title leading-title font-[var(--font-weight-strong)] tabular-nums text-[color:var(--color-text-primary)]">{holdings.length}</span>
        <span className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t('chart.heldByNoOne')}</span>
      </p>
      <span className="flex min-w-0 flex-wrap content-start items-center gap-1.5">
        {holdings.map((holding) => {
          const pressed = samePress(light?.press ?? null, { kind: 'holding', slug: holding.slug });
          return (
            <button
              key={`${holding.slug}:${holding.hold}`}
              type="button"
              data-chart-item
              data-testid="organization-chart-tray-holding"
              data-chart-place={holding.slug}
              aria-pressed={pressed}
              aria-label={[t(`chart.holds.${holding.hold}`), holding.title].join(' · ')}
              title={holding.title}
              onClick={() => press({ kind: 'holding', slug: holding.slug })}
              className={cn(
                MARK,
                'h-6 max-w-[16rem] border-dotted text-label leading-label',
                FADE,
                pressed ? 'border-solid border-[color:var(--color-text-primary)] text-[color:var(--color-text-primary)]' : 'border-[color:var(--color-text-tertiary)] text-[color:var(--color-text-secondary)] hover:text-[color:var(--color-text-primary)]',
                !isLit(light, holding.slug) && DIMMED,
              )}
            >
              <HoldGlyph hold={holding.hold} size={11} />
              <span className="min-w-0 truncate">{holding.short}</span>
            </button>
          );
        })}
      </span>
    </div>
  );
}
