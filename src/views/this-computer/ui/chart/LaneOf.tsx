import { memo } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { StepKind } from '@/shared/lib/work-status/tauri-work-status';
import { sessionColour, type MonitorSession } from '@/widgets/work-monitor';

import { clockMinute } from '../../model/clock';
import { laneWords, markPlaces } from '../../model/lane-words';
import type { Lane } from '../../model/lanes';
import type { TimeWindow } from '../../model/record';
import { useSlide } from './use-slide';

/** The line under a mark keeps clear of it. */
const GAP_ROUND = 'outline-2 outline-[color:var(--color-canvas)]';

interface LaneOfProps {
  session: MonitorSession;
  lane: Lane;
  window: TimeWindow;
  /** From the first moment to the last, in px. */
  width: number;
  onPress: (session: string, atMs: number) => void;
}

/** What one session did, on the time axis of the chart. */
export const LaneOf = memo(function LaneOf({ session, lane, window, width, onPress }: LaneOfProps) {
  const t = useTranslations('workStatus');
  const own = useTranslations('thisComputer');
  const slide = useSlide<HTMLDivElement>(window, width);
  const x = (atMs: number) => (width * (atMs - window.fromMs)) / (window.toMs - window.fromMs);
  const across = ({ fromMs, toMs }: TimeWindow) => ({ left: x(fromMs), width: Math.max(2, x(toMs) - x(fromMs)) });
  const colour = sessionColour(session.hue);
  const marks = markPlaces(lane, window, width);
  const words = laneWords(lane, window, width, { kind: (kind) => own(`kind.${kind}`), commits: (count) => (count === 1 ? own('glance.commit') : t('timeline.commits', { count })), failed: t('timeline.failed') });
  const nameOf = (kind: StepKind, isWait: boolean) => (isWait ? own('glance.waitsTurn', { kind: own(`kind.${kind}`) }) : own(`kind.${kind}`));
  const told = [
    ...lane.blocks.map(({ kind, fromMs, isWait }) => ({ atMs: fromMs, words: nameOf(kind, isWait) })),
    ...lane.commits.map(({ atMs, count }) => ({ atMs, words: t('timeline.commits', { count }) })),
    ...lane.failures.map((atMs) => ({ atMs, words: t('timeline.failed') })),
  ].sort((a, b) => a.atMs - b.atMs).map(({ atMs, words: what }) => `${clockMinute(atMs)} ${what}`);
  return (
    <div data-testid="computer-lane" className="relative h-7 min-w-0 overflow-hidden rounded-chip bg-[color:var(--color-canvas)] [grid-area:lane]">
      <span className="sr-only">{told.join(', ')}</span>
      <div ref={slide} aria-hidden className="absolute inset-y-0 left-2" style={{ width }}>
        {lane.signs.map((sign) => <i key={sign.fromMs} className="absolute top-1/2 h-0.75 -translate-y-1/2 rounded-full opacity-42" style={{ ...across(sign), background: colour }} />)}
        {lane.waits ? <i data-testid="computer-lane-waits" className={cn('absolute top-1/2 h-0.75 -translate-y-1/2 rounded-full bg-[color:var(--color-status-warning)]', GAP_ROUND)} style={across(lane.waits)} /> : null}
        {lane.blocks.map((block) => (
          <button key={block.key} type="button" tabIndex={-1} data-testid="computer-lane-block" data-waits={block.isWait || undefined} title={`${nameOf(block.kind, block.isWait)} · ${clockMinute(block.fromMs)}`} onClick={() => onPress(session.key, block.fromMs)}
            className={cn('pointer-events-auto absolute top-0.75 h-5.5 rounded-chip', GAP_ROUND)} style={{ ...across(block), background: block.isWait ? 'var(--work-unheld-body)' : colour }} />
        ))}
        {lane.commits.map(({ atMs }) => <i key={atMs} title={`${own('glance.commit')} · ${clockMinute(atMs)}`} className={cn('pointer-events-auto absolute top-2.25 size-2.5 -translate-x-1/2 rounded-full border-2 border-[color:var(--color-text-primary)] bg-[color:var(--color-canvas)]', GAP_ROUND)} style={{ left: marks.get(atMs) }} />)}
        {lane.failures.map((atMs) => <i key={atMs} data-testid="computer-lane-failure" title={`${t('timeline.failed')} · ${clockMinute(atMs)}`} className={cn('pointer-events-auto absolute top-2.5 size-2 -translate-x-1/2 rotate-45 bg-[color:var(--color-danger-text)]', GAP_ROUND)} style={{ left: marks.get(atMs) }} />)}
        {words.map(({ key, text, x: left, place }) => (
          <span key={key} className={cn('absolute top-1.5 whitespace-nowrap text-label leading-label', place === 'inside' ? 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-on-accent)]' : place === 'onWait' ? 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]' : 'bg-[color:var(--color-canvas)] px-1 text-[color:var(--color-text-secondary)]')} style={{ left }}>{text}</span>
        ))}
      </div>
    </div>
  );
});
