import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { ChartHolding } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import type { ChartPress } from '../../model/chart-press';
import { holdingMarks } from '../../model/holding-marks';
import { useChartPress } from './chart-press-context';
import { HoldGlyph } from './hold-glyph';

/** A holding mark's box: one line, the caption step, never wider than its place. */
export const MARK =
  'inline-flex h-5 min-w-0 max-w-full items-center gap-1 rounded-micro border px-1.5 text-caption leading-caption whitespace-nowrap';

/** The anchor a line of a press ends at: this holding's mark on this seat or unit. */
export const holdingAnchor = (place: string, holding: Pick<ChartHolding, 'slug' | 'hold'>) =>
  `holding:${place}:${holding.slug}:${holding.hold}`;

/**
 * What a seat or a unit holds, as marks: a holding whose accounts differ by its short name in the
 * tension colour behind the differ sign, the rest one mark per kind with their count. A mark of one
 * holding presses that holding; a mark of several presses `place`, whose panel lists them.
 */
export function HoldingMarks({ place, holds, placePress }: { place: string; holds: readonly ChartHolding[]; placePress: ChartPress }) {
  const t = useTranslations('organization');
  const { press } = useChartPress();
  const marks = holdingMarks(holds);
  if (marks.length === 0) return null;
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1">
      {marks.map((mark) => {
        if (mark.kind === 'differs') {
          const holding = mark.holding;
          return (
            <button
              key={`differs:${holding.slug}:${holding.hold}`}
              type="button"
              data-chart-item
              data-chart-anchor={holdingAnchor(place, holding)}
              data-testid="organization-chart-holding"
              data-differs="true"
              aria-label={[t(`chart.holds.${holding.hold}`), holding.title, t('chart.legend.differs')].join(' · ')}
              title={holding.title}
              onClick={() => press({ kind: 'holding', slug: holding.slug })}
              className={cn(
                MARK,
                'border-[color:var(--color-organization-tension-a42)] bg-[color:var(--color-organization-tension-a12)] text-[color:var(--color-organization-tension)] hover:border-[color:var(--color-organization-tension)]',
              )}
            >
              <span aria-hidden className="flex-none font-[var(--font-weight-strong)]">≠</span>
              <HoldGlyph hold={holding.hold} size={11} className="flex-none" />
              <span className="min-w-0 truncate">{holding.short}</span>
            </button>
          );
        }
        const single = mark.holdings.length === 1 ? mark.holdings[0] : null;
        const name = single
          ? [t(`chart.holds.${mark.hold}`), single.title].join(' · ')
          : t('chart.holdCount', { hold: t(`chart.holds.${mark.hold}`), count: mark.holdings.length });
        return (
          <button
            key={`group:${mark.hold}`}
            type="button"
            data-chart-item
            data-testid="organization-chart-holding"
            data-differs="false"
            aria-label={name}
            title={single ? single.title : name}
            onClick={() => press(single ? { kind: 'holding', slug: single.slug } : placePress)}
            className={cn(
              MARK,
              'border-transparent bg-[color:var(--color-overlay-2)] text-[color:var(--color-text-secondary)] hover:border-[color:var(--color-border-strong)]',
            )}
          >
            <HoldGlyph hold={mark.hold} size={11} />
            {mark.holdings.length > 1 ? <span aria-hidden className="tabular-nums">{mark.holdings.length}</span> : null}
          </button>
        );
      })}
    </span>
  );
}
