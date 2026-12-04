import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import type { ChartStanceMark } from '../../model/chart-press';

/** The words a stance is named by, for assistive technology and the pointer's title. */
export function useStanceName() {
  const t = useTranslations('organization');
  return (mark: ChartStanceMark) => [t(`chart.stances.${mark.stance}`), ...(mark.secondhand ? [t('chart.stances.secondhand')] : [])].join(' · ');
}

/**
 * A stance as a shape: wants a filled dot, opposes a bar in the tension colour, wanting a goal that
 * pulls against this one a ring in the tension colour; known only secondhand, the same shape hollow.
 */
export function StanceGlyph({ mark }: { mark: Pick<ChartStanceMark, 'stance' | 'secondhand'> }) {
  if (mark.stance === 'opposes') {
    return (
      <span
        aria-hidden
        data-stance-shape="bar"
        className={cn(
          'inline-block h-[5px] w-3 flex-none rounded-micro border border-[color:var(--color-organization-tension)]',
          !mark.secondhand && 'bg-[color:var(--color-organization-tension)]',
        )}
      />
    );
  }
  const pulling = mark.stance === 'wantsPulling';
  return (
    <span
      aria-hidden
      data-stance-shape={pulling ? 'ring' : 'dot'}
      className={cn(
        'inline-block size-2 flex-none rounded-full border',
        pulling ? 'border-2 border-[color:var(--color-organization-tension)]' : 'border-[color:var(--color-text-primary)]',
        !pulling && !mark.secondhand && 'bg-[color:var(--color-text-primary)]',
        pulling && mark.secondhand && 'border-dashed',
      )}
    />
  );
}

/** A goal press's stance on a seat or a room's header: the shape on a chip of the canvas, named in words. */
export function StanceMark({ mark, className }: { mark: ChartStanceMark; className?: string }) {
  const name = useStanceName()(mark);
  return (
    <span
      role="img"
      aria-label={name}
      title={name}
      data-testid="organization-chart-stance"
      data-stance={mark.stance}
      data-secondhand={mark.secondhand}
      className={cn('inline-flex h-4 items-center rounded-micro bg-[color:var(--color-canvas)] px-1', className)}
    >
      <StanceGlyph mark={mark} />
    </span>
  );
}
