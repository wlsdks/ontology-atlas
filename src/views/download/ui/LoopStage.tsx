import { useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { PAGE_COLUMN, PAGE_GUTTER } from '@/shared/lib/public-pages/gateway-frame';
import { useRovingRadioGroup } from '@/shared/lib/keyboard/use-roving-radio-group';
import { useSurfaceSwap } from '@/shared/lib/render-timing/use-presence';
import { MOTION } from '@/shared/motion/tokens';

import { GATEWAY_SCREEN_CSS, type GatewayScreenFile, gatewayScreenSrc } from '../model/gateway-screens';

/** What happens after an agent's commit, in order, each with the capture of the app that shows it. */
const ROWS = [
  { id: 'commit', file: 'git' },
  { id: 'marks', file: 'start-map' },
  { id: 'file', file: 'concept-file' },
  { id: 'write', file: 'start-path' },
] as const satisfies readonly { id: string; file: GatewayScreenFile }[];
type RowId = (typeof ROWS)[number]['id'];
const ROW_IDS: readonly RowId[] = ROWS.map((row) => row.id);

const SWAP_MS = MOTION.settle.duration * 1000;

/**
 * The loop after an agent commits: four rows beside one capture. Pressing a row, or reaching it
 * with the arrow keys, swaps the capture in place; nothing advances by itself, so the page needs no
 * pause. Every capture stays mounted in one grid cell, invisible when not chosen, so a swap shows a
 * loaded picture; the swap crossfades over `--motion-settle` and is instant under reduced motion
 * (`.overview-loop-in`, `gateway.css`). The prerendered page shows the first row's capture and all
 * four rows' words. A phone reads the rows as text: a capture at its width is too small to read.
 */
export function LoopStage() {
  const t = useTranslations('download.loop');
  const locale = useLocale();
  const [active, setActive] = useState<RowId>('commit');
  /** No entrance on first paint: the first capture is simply there. */
  const [swapped, setSwapped] = useState(false);
  const { leaving } = useSurfaceSwap(active, SWAP_MS);
  const group = useRovingRadioGroup({
    value: active,
    values: ROW_IDS,
    onChange: (next) => {
      setSwapped(true);
      setActive(next);
    },
  });

  const stateOf = (id: RowId) => (id === active ? 'active' : id === leaving ? 'leaving' : 'hidden');

  return (
    <section
      id="loop"
      data-testid="gateway-loop"
      aria-labelledby="gateway-loop-title"
      className="overview-section w-full scroll-mt-24"
    >
      <div className={cn(PAGE_GUTTER, 'min-w-0')}>
        <div className={cn(PAGE_COLUMN, 'min-w-0')}>
          <h2
            id="gateway-loop-title"
            className="break-keep text-display leading-display font-[var(--font-weight-strong)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]"
          >
            {t('title')}
          </h2>

          <div className="mt-6 grid min-w-0 gap-x-8 gap-y-8 lg:grid-cols-[minmax(0,19rem)_minmax(0,1fr)]">
            <div {...group.groupProps} aria-label={t('listLabel')} data-testid="gateway-loop-rows" className="flex min-w-0 flex-col">
              {ROWS.map(({ id }, index) => {
                const checked = id === active;
                return (
                  <button
                    key={id}
                    type="button"
                    {...group.itemProps(index)}
                    aria-labelledby={`gateway-loop-row-${id}-title`}
                    aria-describedby={`gateway-loop-row-${id}-body`}
                    data-testid={`gateway-loop-row-${id}`}
                    className={cn(
                      'group flex min-w-0 flex-col gap-1 border-l-2 py-2.5 pl-4 pr-2 text-left',
                      'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
                      'transition-colors duration-[var(--motion-fast)]',
                      checked
                        ? 'border-[color:var(--color-indigo-accent)]'
                        : 'border-[color:var(--color-divider)] hover:border-[color:var(--color-border-soft)]',
                    )}
                  >
                    <span
                      id={`gateway-loop-row-${id}-title`}
                      className={cn(
                        'break-keep text-title leading-title font-[var(--font-weight-strong)]',
                        checked
                          ? 'text-[color:var(--color-text-primary)]'
                          : 'text-[color:var(--color-text-secondary)] group-hover:text-[color:var(--color-text-primary)]',
                      )}
                    >
                      {t(`rows.${id}.title`)}
                    </span>
                    <span
                      id={`gateway-loop-row-${id}-body`}
                      className="break-keep [text-wrap:pretty] text-body leading-body text-[color:var(--color-text-secondary)]"
                    >
                      {t(`rows.${id}.body`)}
                    </span>
                  </button>
                );
              })}
            </div>

            <div data-testid="gateway-loop-stage" className="overview-loop-stage grid min-w-0 self-start max-md:hidden [&>*]:[grid-area:1/1]">
              {ROWS.map(({ id, file }) => {
                const state = stateOf(id);
                return (
                  <figure
                    key={id}
                    data-testid={`gateway-loop-capture-${id}`}
                    data-state={state}
                    aria-hidden={state !== 'active' || undefined}
                    className={cn(
                      'min-w-0 overflow-hidden rounded-[var(--radius-panel)] border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)]',
                      state === 'active' && 'relative z-[1]',
                      state === 'active' && swapped && 'overview-loop-in',
                      state === 'leaving' && 'overview-loop-out',
                      state === 'hidden' && 'invisible',
                    )}
                  >
                    <img
                      src={gatewayScreenSrc(file, locale)}
                      width={GATEWAY_SCREEN_CSS.width}
                      height={GATEWAY_SCREEN_CSS.height}
                      alt={t(`rows.${id}.alt`)}
                      loading="lazy"
                      decoding="async"
                      className="block aspect-[1336/860] h-auto w-full break-keep text-body leading-body text-[color:var(--color-text-tertiary)]"
                    />
                  </figure>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
