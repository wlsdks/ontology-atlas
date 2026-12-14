import { useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { PAGE_COLUMN, PAGE_GUTTER } from '@/shared/lib/public-pages/gateway-frame';
import { useRovingRadioGroup } from '@/shared/lib/keyboard/use-roving-radio-group';
import { useMediaQuery } from '@/shared/lib/use-media-query';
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

/** Below `md` no capture stands beside the rows, so they are a plain list with nothing to choose. */
const NARROW_QUERY = '(width < 48rem)';

const ROW_TITLE = 'break-keep text-title leading-title font-[var(--font-weight-strong)]';
const ROW_BODY = 'break-keep [text-wrap:pretty] text-body leading-body text-[color:var(--color-text-secondary)]';
const STEP_NUMBER = 'font-mono text-label leading-label text-[color:var(--color-text-tertiary)] tabular-nums';

/**
 * The loop after an agent commits: four numbered steps in a row over one capture as wide as the
 * hero's window, so its words stay legible. Pressing a row, or reaching it
 * with the arrow keys, swaps the capture in place; nothing advances by itself, so the page needs no
 * pause. Every capture stays mounted in one grid cell, invisible when not chosen, so a swap shows a
 * loaded picture; the swap crossfades over `--motion-settle`, opacity only, so reduced motion keeps
 * it (`.overview-loop-in`, `gateway.css`). The chosen row is its own surface and border with its
 * title at full ink; the four share one height. The prerendered page shows the first row's capture
 * and all four rows' words. Below `md` the rows are a plain list, with no choice and no capture: a
 * capture at a phone's width is too small to read. The prerender is the wide group; its chosen look
 * starts at `md`, so a phone shows no chosen row before its list replaces the group.
 */
export function LoopStage() {
  const t = useTranslations('download.loop');
  const locale = useLocale();
  const narrow = useMediaQuery(NARROW_QUERY);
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

          <div className="mt-6 flex min-w-0 flex-col gap-4">
            {narrow ? (
              <ol data-testid="gateway-loop-rows" aria-label={t('listLabel')} className="flex min-w-0 flex-col gap-5">
                {ROWS.map(({ id }, index) => (
                  <li key={id} data-testid={`gateway-loop-row-${id}`} className="flex min-w-0 flex-col gap-1">
                    <span className={STEP_NUMBER}>{index + 1}</span>
                    <h3 className={cn(ROW_TITLE, 'text-[color:var(--color-text-primary)]')}>{t(`rows.${id}.title`)}</h3>
                    <p className={ROW_BODY}>{t(`rows.${id}.body`)}</p>
                  </li>
                ))}
              </ol>
            ) : (
              <div
                {...group.groupProps}
                aria-label={t('listLabel')}
                data-testid="gateway-loop-rows"
                className="grid min-w-0 gap-3 md:grid-cols-2 lg:grid-cols-4"
              >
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
                        'group flex min-w-0 flex-col gap-1.5 rounded-[var(--radius-card)] border p-4 text-left',
                        'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
                        'transition-colors duration-[var(--motion-fast)]',
                        checked
                          ? 'border-[color:var(--color-border-soft)] md:border-[color:var(--color-border-strong)] md:bg-[color:var(--color-elevated)]'
                          : 'border-[color:var(--color-border-soft)] md:hover:bg-[color:var(--color-panel)]',
                      )}
                    >
                      <span className={cn(STEP_NUMBER, checked && 'text-[color:var(--color-text-secondary)]')}>{index + 1}</span>
                      <span
                        id={`gateway-loop-row-${id}-title`}
                        className={cn(
                          ROW_TITLE,
                          checked
                            ? 'text-[color:var(--color-text-primary)]'
                            : 'text-[color:var(--color-text-secondary)] group-hover:text-[color:var(--color-text-primary)]',
                        )}
                      >
                        {t(`rows.${id}.title`)}
                      </span>
                      <span
                        id={`gateway-loop-row-${id}-body`}
                        className={cn(ROW_BODY, !checked && 'text-[color:var(--color-text-tertiary)]')}
                      >
                        {t(`rows.${id}.body`)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            <div data-testid="gateway-loop-stage" className="overview-window-span grid min-w-0 max-md:hidden [&>*]:[grid-area:1/1]">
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
