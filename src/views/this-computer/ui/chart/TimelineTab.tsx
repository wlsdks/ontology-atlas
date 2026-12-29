import { useMemo, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import { writeLoadRead } from '@/shared/lib/preferences/work-status-preferences';
import { useViewportBelow } from '@/shared/lib/use-viewport-below';
import { Button } from '@/shared/ui';

import type { Monitor } from '@/widgets/work-monitor';
import { PROBE, stepsKnownFromMs, useCodeAdvance, useFrozen } from '@/widgets/work-monitor';
import type { Chart } from '../../model/chart-choice';
import { useBox, type Box } from './Drawing';
import { MinuteTable } from './MinuteTable';
import { Plot } from './Plot';
import { SessionSteps } from './SessionSteps';
import { STEPS_WIDTH, type TimelineSize } from './timeline-layout';
import { minutesOf } from './timeline-minutes';
import { momentAt, momentsIn, recordOf, windowOf } from './timeline-series';
import { commitsOf, failuresOf, stepsOf } from './timeline-work';
import { WatchList } from './WatchList';

const BYTES_PER_GB = 1024 ** 3;
/** The table's columns before the command. */
const TABLE_SIDES = 400;

/** The last fifteen minutes of this computer or one session: what was used, what ran, and what the sessions did. */
export function TimelineTab({ monitor, chart, asTable }: { monitor: Monitor; chart: Chart; asTable: boolean }) {
  const t = useTranslations('workStatus');
  const small = useViewportBelow(1200);
  const wide = !useViewportBelow(1801);
  const size: TimelineSize = small ? 's' : wide ? 'w' : 'm';
  const body = useRef<HTMLSpanElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  const advance = useCodeAdvance(body, label);
  const panes = useRef<HTMLDivElement>(null);
  const room = useBox(panes);
  const off = !monitor.switches.load;
  const { selected, trail } = monitor;
  const steps = useMemo(() => (selected && size !== 's' ? stepsOf([selected], trail.hands) : []), [selected, size, trail.hands]);
  // Told rather than measured, so the plot takes its new width in the frame the steps come in.
  const box = room && { width: room.width - (steps.length > 0 ? STEPS_WIDTH[size] : 0), height: room.height };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <span aria-hidden className="pointer-events-none invisible absolute">
        <span ref={body} className="absolute font-mono text-body">{PROBE}</span>
        <span ref={label} className="absolute font-mono text-label">{PROBE}</span>
      </span>
      {off ? (
        <div data-testid="timeline-off" className="flex-none px-5 pb-6 pt-5 text-body leading-body">
          <p className="text-title leading-title font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t('load.off')}</p>
          <p className="mt-1.5 text-[color:var(--color-text-secondary)]">{t('reads.load.caption')}</p>
          <Button size="md" variant="primary" className="mt-4" onClick={() => writeLoadRead(true)}>{t('reads.turnOn')}</Button>
        </div>
      ) : null}
      <WatchList monitor={monitor} />
      <div ref={panes} className="flex min-h-0 flex-1">
        <ChartPane monitor={monitor} chart={chart} asTable={asTable} size={size} box={box} off={off} codeAdvance={advance.label} />
        {selected && steps.length > 0 ? <SessionSteps hue={selected.hue} steps={steps} width={STEPS_WIDTH[size]} codeAdvance={advance.label} /> : null}
      </div>
    </div>
  );
}

function ChartPane({ monitor, chart, asTable, size, box, off, codeAdvance }: { monitor: Monitor; chart: Chart; asTable: boolean; size: TimelineSize; box: Box | null; off: boolean; codeAdvance: number }) {
  const t = useTranslations('workStatus');
  const { load } = monitor;
  const [pointedMs, setPointedMs] = useState<number | null>(null);
  const [heldMs, setHeldMs] = useState(chart.at);
  const [openedAt, setOpenedAt] = useState(chart.at);
  if (openedAt !== chart.at) {
    setOpenedAt(chart.at);
    if (chart.at !== null) setHeldMs(chart.at);
  }
  // Time stands still under the crosshair.
  const [{ sessions, nowMs, activity, trail, load: read }] = useFrozen(monitor, pointedMs !== null || heldMs !== null);

  const single = sessions.find(session => session.key === monitor.selected?.key) ?? null;
  const { history } = read;
  const { unit } = chart;
  const window = useMemo(() => windowOf(history, nowMs, chart.span ?? (off ? 15 : null)), [history, nowMs, chart.span, off]);
  const record = useMemo(() => recordOf(history, sessions, single, unit, window), [history, sessions, single, unit, window]);
  const drawn = useMemo(() => momentsIn(record, window), [record, window]);
  // A moment this history does not hold, as after a reload, is let go.
  if (heldMs !== null && momentAt(drawn, heldMs) === null) setHeldMs(null);
  const charted = useMemo(() => (single ? [single] : sessions), [single, sessions]);
  const steps = useMemo(() => stepsOf(charted, trail.hands), [charted, trail.hands]);
  const last = history.moments.at(-1);
  const failed = load.status === 'failed';
  const subtitleClass = 'flex min-w-0 items-center gap-4.5 whitespace-nowrap text-[color:var(--color-text-tertiary)]';
  const name = single ? single.name : t('computer.name');
  const capacity = unit === 'cpu' ? (history.computer?.coreCount ?? null) : history.computer && Math.round(history.computer.memoryBytes / BYTES_PER_GB);

  return (
    <section aria-label={name} data-testid="timeline-chart" className="relative min-w-0 flex-1 overflow-hidden text-body leading-body">
      <div className="absolute left-5 right-5 top-3 z-10 flex h-8 items-center gap-2">
        {off || asTable ? null : failed ? (
          <p className={subtitleClass}>{t('tower.failed')}</p>
        ) : capacity === null ? null : (
          <p className={subtitleClass}>
            {unit === 'cpu' ? t('timeline.unitCores', { total: capacity }) : t('timeline.unitMemory', { total: capacity })}
            {single ? null : <span className="flex items-center gap-1.5"><i aria-hidden className="size-2.25 bg-[color:var(--work-unheld)]" />{t('resources.outsidePrograms')}</span>}
          </p>
        )}
      </div>
      {box === null ? null : asTable && !off ? (
        <MinuteTable label={name} rows={minutesOf(history, sessions, single, steps, window)} single={single} usesRead={monitor.switches.list} startedAtMs={history.startedAtMs} commandRoom={Math.max(12, Math.floor((box.width - TABLE_SIDES) / (codeAdvance * 1.13)))} />
      ) : (
        <>
          {!off && drawn.length === 0 && !failed ? <p className="absolute left-5 top-22 text-[color:var(--color-text-secondary)]">{t('timeline.first')}</p> : null}
          <Plot
            box={box}
            size={size}
            window={window}
            load={off ? null : { record, moments: drawn, unit, capacity, live: last !== undefined && !('missing' in last) && !failed, recordedFromMs: history.startedAtMs }}
            sessions={charted}
            single={single !== null}
            steps={steps}
            usesRead={monitor.switches.list}
            stepsKnownFromMs={trail.status === 'read' ? stepsKnownFromMs(charted, trail.hands, window.fromMs) : null}
            failures={single ? failuresOf(steps, window) : []}
            commits={commitsOf({ sessions, activity }, single, window)}
            crosshair={{ pointedMs, heldMs, onPoint: setPointedMs, onHold: setHeldMs }}
            onSession={(session, atMs) => chart.choose({ session: session.key, at: atMs })}
            codeAdvance={codeAdvance}
          />
        </>
      )}
    </section>
  );
}
