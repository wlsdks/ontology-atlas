import type { CSSProperties } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { PAGE_COLUMN, PAGE_GUTTER } from '@/shared/lib/public-pages/gateway-frame';

import { GATEWAY_SCREEN_CSS, type GatewayScreenFile, gatewayScreenSrc } from '../model/gateway-screens';

/**
 * What happens after an agent's commit, in order, each with the part of a capture that shows it: the
 * point to centre and the width that must fit, in the capture's CSS pixels. A crop is drawn as
 * large as its tile lets that width fit, never past 1:1 (0.85 of it at 1440).
 */
const ROWS = [
  { id: 'commit', file: 'git', focus: { x: 390, y: 377, width: 600 } },
  { id: 'marks', file: 'start-map', focus: { x: 820, y: 590, width: 560 } },
  { id: 'file', file: 'concept-file', focus: { x: 700, y: 290, width: 640 } },
  { id: 'write', file: 'start-path', focus: { x: 668, y: 430, width: 600 } },
] as const satisfies readonly { id: string; file: GatewayScreenFile; focus: { x: number; y: number; width: number } }[];

const STEP_NUMBER = 'font-mono text-label leading-label text-[color:var(--color-text-tertiary)] tabular-nums';

/**
 * The loop after an agent commits: four steps, two by two, each a crop of the app on this
 * repository over its number, title and body. Nothing moves and nothing is chosen; the hero plays
 * the first three, and this is where each is read at leisure. A phone reads the steps as a list:
 * a crop at its width is too small to read.
 */
export function LoopStage() {
  const t = useTranslations('download.loop');
  const locale = useLocale();

  return (
    <section
      id="loop"
      data-testid="gateway-loop"
      aria-labelledby="gateway-loop-title"
      className={cn(PAGE_GUTTER, 'overview-section w-full scroll-mt-24')}
    >
      <div className={cn(PAGE_COLUMN, 'min-w-0')}>
        <h2 id="gateway-loop-title" className="overview-heading break-keep">
          {t('title')}
        </h2>

        <ol
          data-testid="gateway-loop-rows"
          aria-label={t('listLabel')}
          className="mt-8 grid min-w-0 gap-x-6 gap-y-6 md:grid-cols-2 md:gap-y-12"
        >
          {ROWS.map(({ id, file, focus }, index) => (
            <li key={id} data-testid={`gateway-loop-row-${id}`} className="flex min-w-0 flex-col">
              <figure
                data-testid={`gateway-loop-capture-${id}`}
                className="overview-crop max-md:hidden rounded-[var(--radius-panel)] border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)]"
                style={{ '--focus-x': focus.x, '--focus-y': focus.y, '--focus-width': focus.width } as CSSProperties}
              >
                <img
                  src={gatewayScreenSrc(file, locale)}
                  width={GATEWAY_SCREEN_CSS.width}
                  height={GATEWAY_SCREEN_CSS.height}
                  alt={t(`rows.${id}.alt`)}
                  loading="lazy"
                  decoding="async"
                  className="break-keep text-body leading-body text-[color:var(--color-text-tertiary)]"
                />
              </figure>
              <div className="flex min-w-0 gap-3 md:mt-5">
                <span className={cn(STEP_NUMBER, 'pt-0.5')}>{index + 1}</span>
                <div className="flex min-w-0 flex-col gap-1.5">
                  <h3 className="break-keep text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
                    {t(`rows.${id}.title`)}
                  </h3>
                  <p className="max-w-[32rem] break-keep [text-wrap:pretty] text-body leading-body text-[color:var(--color-text-secondary)]">
                    {t(`rows.${id}.body`)}
                  </p>
                </div>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
