import type { CSSProperties } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { PAGE_COLUMN, PAGE_GUTTER } from '@/shared/lib/public-pages/gateway-frame';

import {
  GATEWAY_SCREEN_CSS,
  type GatewayScreenFile,
  type GatewayScreenLocale,
  gatewayScreenLocale,
  gatewayScreenSrc,
} from '../model/gateway-screens';

/** A crop's top left and width in the capture's CSS pixels; its height follows the tile's 508:300. */
type Crop = { x: number; y: number; width: number };

/**
 * What happens after an agent's commit, in order, each with the part of a capture that shows it.
 * Each crop's edges fall on a pane's edge or in empty space in both locales' captures, so no word
 * is cut; the tile always shows exactly the crop, the 2x capture keeping it sharp up to 2:1. The
 * Korean map lays its domains out apart from the English one, so it has its own crop.
 */
const ROWS = [
  { id: 'commit', file: 'git', crop: { en: { x: 436, y: 206, width: 520 } } },
  { id: 'marks', file: 'start-map', crop: { en: { x: 600, y: 470, width: 440 }, ko: { x: 618, y: 500, width: 440 } } },
  { id: 'file', file: 'concept-file', crop: { en: { x: 344, y: 88, width: 668 } } },
  { id: 'write', file: 'start-path', crop: { en: { x: 358, y: 250, width: 620 } } },
] as const satisfies readonly { id: string; file: GatewayScreenFile; crop: { en: Crop } & Partial<Record<GatewayScreenLocale, Crop>> }[];

function cropFor(crop: { en: Crop } & Partial<Record<GatewayScreenLocale, Crop>>, locale: string): Crop {
  return crop[gatewayScreenLocale(locale)] ?? crop.en;
}

const STEP_NUMBER = 'mr-2.5 font-mono font-normal text-[color:var(--color-text-tertiary)] tabular-nums';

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
          {ROWS.map(({ id, file, crop }, index) => {
            const { x, y, width } = cropFor(crop, locale);
            return (
            <li key={id} data-testid={`gateway-loop-row-${id}`} className="flex min-w-0 flex-col">
              <figure
                data-testid={`gateway-loop-capture-${id}`}
                className="overview-crop max-md:hidden rounded-[var(--radius-panel)] border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)]"
                style={{ '--crop-x': x, '--crop-y': y, '--crop-width': width } as CSSProperties}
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
              <div className="flex min-w-0 flex-col gap-1.5 md:mt-5">
                <h3 className="break-keep text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
                  <span className={STEP_NUMBER}>{index + 1}</span>
                  {t(`rows.${id}.title`)}
                </h3>
                <p className="max-w-[32rem] break-keep [text-wrap:pretty] text-body leading-body text-[color:var(--color-text-secondary)]">
                  {t(`rows.${id}.body`)}
                </p>
              </div>
            </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
