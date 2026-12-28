import { useMemo, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { writeLoadRead } from '@/shared/lib/preferences/work-status-preferences';
import { useViewportBelow } from '@/shared/lib/use-viewport-below';
import { Button, Select } from '@/shared/ui';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';

import type { Monitor, MonitorSession } from '../../model/monitor-view';
import { stepsKnownFromMs } from '../../model/steps-known';
import { SessionTile } from '../SessionTile';
import { PROBE, useCodeAdvance } from '../sessions/use-code-advance';
import { useFrozen } from '../sessions/use-frozen';
import { useBox, type Box } from './Drawing';
import { MinuteTable } from './MinuteTable';
import { Plot } from './Plot';
import { SessionSteps } from './SessionSteps';
import { LIST_WIDTH, STEPS_WIDTH, type TimelineSize } from './timeline-layout';
import { minutesOf } from './timeline-minutes';
import { momentAt, momentsIn, recordOf, windowOf } from './timeline-series';
import { commitsOf, failuresOf, stepsOf } from './timeline-work';
import { ComputerTile, WatchList } from './WatchList';

const BYTES_PER_GB = 1024 ** 3;
/** The table's columns before the command. */
const TABLE_SIDES = 400;

/** The last fifteen minutes of this computer or one session: what was used, what ran, and what the sessions did. */
export function TimelineTab({ monitor, listWidth }: { monitor: Monitor; /** What the list of work takes of the window. */ listWidth: number }) {
  const t = useTranslations('workStatus');
  const small = useViewportBelow(1200 + listWidth);
  const hasWatchList = !useViewportBelow(1040 + listWidth);
  const wide = !useViewportBelow(1801 + listWidth);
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
  const box = room && { width: room.width - (hasWatchList ? LIST_WIDTH[size] : 0) - (steps.length > 0 ? STEPS_WIDTH[size] : 0), height: room.height };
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
      <div ref={panes} className="flex min-h-0 flex-1">
        {hasWatchList ? <WatchList monitor={monitor} size={size} /> : null}
        <ChartPane monitor={monitor} choosesInHeading={!hasWatchList} size={size} box={box} off={off} codeAdvance={advance.label} />
        {selected && steps.length > 0 ? <SessionSteps hue={selected.hue} steps={steps} width={STEPS_WIDTH[size]} codeAdvance={advance.label} /> : null}
      </div>
    </div>
  );
}

const THIS_COMPUTER = 'computer';

/** What the chart shows, where the watch list has no room: this computer or one of its sessions. */
function ChartedSelect({ sessions, charted, onChoose }: { sessions: readonly MonitorSession[]; charted: MonitorSession | null; onChoose: (key: string | null) => void }) {
  const t = useTranslations('workStatus');
  return (
    <div className="relative min-w-0">
      <Select size="md" ariaLabel={t('tab.timeline')} data-testid="timeline-charted" className="[&>button]:pl-9.5" value={charted?.key ?? THIS_COMPUTER}
        options={[{ value: THIS_COMPUTER, label: t('computer.name') }, ...sessions.map(({ key, name }) => ({ value: key, label: name }))]}
        onChange={value => onChoose(value === THIS_COMPUTER ? null : value)} />
      <span className="pointer-events-none absolute left-2.5 top-1.75 flex">{charted ? <SessionTile number={charted.number} hue={charted.hue} /> : <ComputerTile />}</span>
    </div>
  );
}

function ChartPane({ monitor, choosesInHeading, size, box, off, codeAdvance }: { monitor: Monitor; /** No watch list stands beside the chart. */ choosesInHeading: boolean; size: TimelineSize; box: Box | null; off: boolean; codeAdvance: number }) {
  const t = useTranslations('workStatus');
  const { address, go, load } = monitor;
  const [asTable, setAsTable] = useArrivalMemory(`work-status:chart-table:${monitor.root}`, false);

  const [pointedMs, setPointedMs] = useState<number | null>(null);
  const [heldMs, setHeldMs] = useState(address.at);
  const [openedAt, setOpenedAt] = useState(address.at);
  if (openedAt !== address.at) {
    setOpenedAt(address.at);
    if (address.at !== null) setHeldMs(address.at);
  }
  // Time stands still under the crosshair.
  const [{ sessions, nowMs, activity, trail, load: read }] = useFrozen(monitor, pointedMs !== null || heldMs !== null);

  const single = sessions.find(session => session.key === monitor.selected?.key) ?? null;
  const { history } = read;
  const { unit } = address;
  const window = useMemo(() => windowOf(history, nowMs, address.span ?? (off ? 15 : null)), [history, nowMs, address.span, off]);
  const record = useMemo(() => recordOf(history, sessions, single, unit, window), [history, sessions, single, unit, window]);
  const drawn = useMemo(() => momentsIn(record, window), [record, window]);
  // A moment this history does not hold, as after a reload, is let go.
  if (heldMs !== null && momentAt(drawn, heldMs) === null) setHeldMs(null);
  const charted = useMemo(() => (single ? [single] : sessions), [single, sessions]);
  const steps = useMemo(() => stepsOf(charted, trail.hands), [charted, trail.hands]);
  const last = history.moments.at(-1);
  const failed = load.status === 'failed';
  const subtitleClass = cn('absolute left-5 flex items-center gap-4.5 whitespace-nowrap text-[color:var(--color-text-tertiary)]', choosesInHeading ? 'top-13' : 'top-11.5');
  const name = single ? single.name : t('computer.name');
  const capacity = unit === 'cpu' ? (history.computer?.coreCount ?? null) : history.computer && Math.round(history.computer.memoryBytes / BYTES_PER_GB);

  return (
    <section aria-label={name} data-testid="timeline-chart" className="relative min-w-0 flex-1 overflow-hidden text-body leading-body">
      {off || asTable ? null : failed ? (
        <p className={subtitleClass}>{t('tower.failed')}</p>
      ) : capacity === null ? null : (
        <p className={subtitleClass}>
          {unit === 'cpu' ? t('timeline.unitCores', { total: capacity }) : t('timeline.unitMemory', { total: capacity })}
          {single ? null : <span className="flex items-center gap-1.5"><i aria-hidden className="size-2.25 bg-[color:var(--work-unheld)]" />{t('resources.outsidePrograms')}</span>}
        </p>
      )}
      <div className="absolute left-5 right-4 top-4 z-10 flex h-8 items-center gap-2">
        {choosesInHeading ? <ChartedSelect sessions={monitor.sessions} charted={monitor.selected} onChoose={go.select} /> : (
          <h2 className="flex min-w-0 items-center gap-2 text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
            {single ? <SessionTile number={single.number} hue={single.hue} /> : null}
            <span className="truncate" title={name}>{name}</span>
          </h2>
        )}
        <div className="ml-auto flex flex-none items-center gap-2">
          {off ? null : <Button size="sm" variant="ghost" data-testid="timeline-as-table" className="text-[color:var(--color-text-secondary)]" onClick={() => setAsTable(!asTable)}>{t(asTable ? 'timeline.asChart' : 'timeline.asTable')}</Button>}
          {off || asTable ? null : <SegmentedControl ariaLabel={`${t('timeline.cpu')}, ${t('timeline.memory')}`} testId="timeline-unit" value={unit} options={[{ value: 'cpu', label: t('timeline.cpu') }, { value: 'memory', label: t('timeline.memory') }]} onChange={next => go.setTimeline({ unit: next })} />}
          <SegmentedControl ariaLabel={t('timeline.time')} testId="timeline-span" value={window.minutes} options={([5, 15] as const).map(minutes => ({ value: minutes, label: t('timeline.range', { minutes }) }))} onChange={next => go.setTimeline({ span: next })} />
        </div>
      </div>
      {box === null ? null : asTable && !off ? (
        <MinuteTable label={name} rows={minutesOf(history, sessions, single, steps, window)} single={single} usesRead={monitor.switches.list} startedAtMs={history.startedAtMs} commandRoom={Math.max(12, Math.floor((box.width - TABLE_SIDES) / (codeAdvance * 1.13)))} />
      ) : (
        <>
          {!off && drawn.length === 0 && !failed ? <p className="absolute left-5 top-26 text-[color:var(--color-text-secondary)]">{t('timeline.first')}</p> : null}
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
            onSession={(session, atMs) => go.setTimeline({ session: session.key, at: atMs })}
            codeAdvance={codeAdvance}
          />
        </>
      )}
    </section>
  );
}
