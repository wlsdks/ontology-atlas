import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { BEAT, ms, runShift, type PreviewRun } from '../preview-clock';
import { tickedCount, useRunClock } from '../use-run-clock';
import type { SpecimenLayer } from './specimen-layer';
import { conceptFraction, dayFraction, linkPath, MERGE_Y, MERGES, MERGE_SCENE as SCENE } from './merge-specimen';

const percent = (fraction: number) => `${(fraction * 100).toFixed(3)}%`;

/** The plate's width in px, measured before paint and again when it changes. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    setWidth(element.clientWidth);
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/**
 * Merge history on a sample day: merges stand on the day's axis at their own time, and a line runs up
 * from each to the concept its files touched.
 */
export function MergeSpecimen({ run, layer = 'whole' }: { run: PreviewRun; layer?: SpecimenLayer }) {
  const t = useTranslations('previewStage.merge');
  const [ref, width] = useWidth();
  const arriving = run.kind === 'arrive';
  const moving = run.kind !== 'still';
  const shift = runShift(SCENE, run.kind);
  const tickLandings = useMemo(() => SCENE.ticks.map(tick => tick.landAt + shift), [shift]);
  const linkLandings = useMemo(() => SCENE.links.map(link => link.landAt + shift), [shift]);
  const passed = useRunClock(run, run.kind === 'replay' ? [BEAT.fast, ...linkLandings] : [...tickLandings, ...linkLandings]);
  const lines = width > 0 && <svg className="preview-stage-links" width={width} height={MERGE_Y.height} aria-hidden>
    {SCENE.links.map(link => <path key={`${link.merge}-${link.concept}`} pathLength={1} d={linkPath(width, MERGES[link.merge].minute, link.concept)}
      data-off-map={link.concept === 'offMap' || undefined}
      className={cn('preview-stage-link', moving && 'preview-stage-trace')} style={{ '--preview-at': ms(link.drawAt + shift) } as CSSProperties} />)}
  </svg>;
  if (layer === 'assemble') return <div ref={ref} className="relative" style={{ height: MERGE_Y.height }}>{lines}</div>;
  return <div ref={ref} className="relative" style={{ height: MERGE_Y.height }}>
    <p className="flex items-baseline gap-2.5">
      <span data-merge-count className="min-w-[2ch] text-display leading-display font-[var(--font-weight-strong)] tabular-nums text-[color:var(--color-text-primary)]">
        {run.kind === 'replay' ? SCENE.ticks.length : tickedCount(run, passed, tickLandings)}
      </span>
      <span className="text-body leading-body text-[color:var(--color-text-secondary)]">{t('count')}</span>
    </p>
    {lines}
    {SCENE.concepts.map(concept => {
      const at = { '--preview-at': ms(concept.markAt + shift), left: percent(conceptFraction(concept.concept)) } as CSSProperties;
      const landings = SCENE.links.flatMap((link, index) => (link.concept === concept.concept ? [linkLandings[index]] : []));
      return <div key={concept.concept}>
        <div className={cn('preview-stage-concept', arriving && 'preview-stage-fade')} style={{ ...at, top: MERGE_Y.conceptName }}>
          <p className="text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t(`concepts.${concept.concept}.name`)}</p>
          <p className="text-label leading-label tabular-nums text-[color:var(--color-text-secondary)]">
            {t('touched', { domain: t(`concepts.${concept.concept}.domain`), count: tickedCount(run, passed, landings) })}
          </p>
        </div>
        <span data-off-map={concept.concept === 'offMap' || undefined} className={cn('preview-stage-mark', arriving && 'preview-stage-settle')}
          style={{ ...at, top: MERGE_Y.mark - MERGE_Y.markRadius }} />
      </div>;
    })}
    {SCENE.ticks.map(tick => <span key={tick.minute} className={cn('preview-stage-tick', arriving && 'preview-stage-drop')}
      style={{ left: percent(dayFraction(tick.minute)), top: MERGE_Y.tickTop, '--preview-at': ms(tick.dropAt + shift) } as CSSProperties} />)}
    <span className={cn('preview-stage-axis', arriving && 'preview-stage-draw')} style={{ top: MERGE_Y.axis, '--preview-at': ms(shift) } as CSSProperties} />
    {SCENE.hours.map(hour => <span key={hour.hour} className={cn('preview-stage-hour', arriving && 'preview-stage-fade')}
      style={{ left: percent(dayFraction(hour.hour * 60)), top: MERGE_Y.hourLabel, '--preview-at': ms(hour.at + shift) } as CSSProperties}>
      {`${String(hour.hour).padStart(2, '0')}:00`}
    </span>)}
  </div>;
}
