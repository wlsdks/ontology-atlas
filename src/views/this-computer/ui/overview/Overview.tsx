import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useScreenEscape } from '@/shared/lib/overlays/escape-layers';
import { writeLoadRead } from '@/shared/lib/preferences/work-status-preferences';
import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';
import { useThisComputer } from '@/shared/lib/work-status/this-computer';
import { Button } from '@/shared/ui';
import { AgentMark } from '@/shared/ui/marks/service-marks/agent-mark';
import { CleanupSeat, DiskBlock, diskNow, DiskMeter, useDiskRun, useLastSamples, useProgramName, type Monitor } from '@/widgets/work-monitor';

import { agentsAtTurn, factsOf, holdGlance, leadOf, NOTHING_HELD, stageOf, UNUSED, usesOf, type Facts, type Held, type Stage, type Uses } from '../../model/glance';
import { ANSWER_WIDTH, NO_REACH, answerPlace, columnAt, type AnswerPlace, type Neighbour } from '../../model/glance-layout';
import { withToldCores } from '../../model/split';
import { useBox } from '../chart/Drawing';
import { Column, Ground, OUTSIDE_INKS, PRESS, ProgramIcon, SLIDE } from './Columns';
import { DiskDoor } from './DiskDoor';
import { LoadBar } from './LoadBar';
import { ProgramList } from './ProgramList';
import { SessionColumns } from './SessionColumns';

/** The line of an agent's folder under its mark. */
const FOLDER_LINE = 26;

/** What the right side shows: the columns, the programs as a list, or the disk. */
export type Side = 'columns' | 'programs' | 'disk';

const ANSWER_WITH_BUTTON = 60;
const ANSWER_ALONE = 24;
/** The lower part never gets lower than its columns need; the page scrolls instead. */
const LOWEST = 'min-h-130';

interface Answer {
  area: 'sessions' | 'programs' | 'agents';
  place: AnswerPlace;
  /** The key of the session it leads to. */
  session: string | null;
}

/** The answer stands beside the column that leads, wherever that is drawn. */
function answerOf(held: Held, facts: Facts, { widths, heights }: Stage, stays: boolean): Answer | null {
  const { full } = heights;
  const row = (width: number, places: Held['programs'], of: readonly { key: string; uses: Uses }[], shift = 0): Neighbour[] =>
    places.map(({ key }, index) => {
      const { left, unit, bar } = columnAt(width, places.length, index);
      return { left: shift + left, unit, bar, ...(of.find((each) => each.key === key)?.uses ?? UNUSED) };
    });
  // Memory alone does not tell who uses the most.
  const isUnread = (columns: readonly Neighbour[], index: number) => columns[index]!.cores === null;
  for (const { session, kinds, total } of facts.sessions) {
    if (!held.lead?.startsWith(`session:${session.key}:`)) continue;
    const at = widths.sessions.find(({ key }) => key === session.key);
    if (!at) return null;
    const places = held.kinds[session.key] ?? [];
    const index = at.isOpen ? places.findIndex(({ key }) => leadOf.session(session.key, key) === held.lead) : 0;
    if (index < 0) return null;
    const columns = at.isOpen ? row(at.width, places, kinds, at.left) : [{ ...columnAt(at.width, 1, 0), left: at.left, ...(total ?? UNUSED) }];
    if (isUnread(columns, index)) return null;
    return { area: 'sessions', session: session.key, place: answerPlace(columns, index, { full, ground: heights.sessionsGround, edge: at.left + at.width + widths.gap / 2, height: ANSWER_WITH_BUTTON, stays }) };
  }
  const outside = (area: 'programs' | 'agents', width: number, ground: number): Answer | null => {
    const index = held[area].findIndex(({ key }) => leadOf[area === 'programs' ? 'program' : 'agent'](key) === held.lead);
    const columns = row(width, held[area], facts[area]);
    return index < 0 || isUnread(columns, index) ? null : { area, session: null, place: answerPlace(columns, index, { full, ground, edge: width, height: ANSWER_ALONE, stays }) };
  };
  return outside('programs', widths.right.width, heights.programsGround) ?? outside('agents', widths.agents, heights.agentsGround);
}

function Key({ ink, children }: { ink: string; children: string }) {
  return <span className="flex items-center gap-2"><i aria-hidden className="h-4 w-2.5 rounded-micro" style={{ background: ink }} />{children}</span>;
}

function LowerPart({ sample, facts, monitor, side, onSide }: { sample: LoadRead; facts: Facts; monitor: Monitor; side: Side; onSide: (side: Side) => void }) {
  const t = useTranslations('workStatus');
  const own = useTranslations('thisComputer');
  const nameOf = useProgramName();
  const { nowMs, go, root, visible } = monitor;
  const disk = useDiskRun(root, visible);
  const offered = diskNow(disk);
  const stand = useRef<HTMLDivElement>(null);
  const box = useBox(stand);
  const more = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const isTurned = useRef(false);
  const [pressed, setPressed] = useState<ReadonlySet<string>>(new Set());
  const [turn, setTurn] = useState(0);
  const [agentTurn, setAgentTurn] = useState(0);
  const [isPointed, setPointed] = useState(false);
  const [kept, setKept] = useState(NOTHING_HELD);
  const [overFor, setOverFor] = useState<string | null>(null);

  // What was pressed leaves with its side: the keyboard goes on from the button that ends the new one, or from the heading.
  const turnTo = (next: Side) => {
    isTurned.current = true;
    onSide(next);
  };
  useLayoutEffect(() => {
    if (!isTurned.current) return;
    isTurned.current = false;
    (more.current ?? heading.current)?.focus({ preventScroll: true });
  }, [side]);
  const close = () => turnTo('columns');
  useScreenEscape(side !== 'columns', close);

  const width = box?.width ?? 0;
  const held = box === null ? kept : holdGlance(kept, { sample, facts, width, nowMs, pressed, isPointed });
  if (held !== kept) setKept(held);

  const stage = box && stageOf(held, facts, box, NO_REACH, turn);
  const agents = stage ? agentsAtTurn(held, facts, stage.widths.rooms.agents, agentTurn) : held.agents;
  const shownNow = { ...held, agents };
  let answer = stage && answerOf(shownNow, facts, stage, overFor === held.lead);
  let drawn = stage;
  if (box && answer?.place.isOver) {
    drawn = stageOf(held, facts, box, { ...NO_REACH, [answer.area]: (answer.session ? ANSWER_WITH_BUTTON : ANSWER_ALONE) + 4 }, turn);
    answer = answerOf(shownNow, facts, drawn, true);
    if (overFor !== held.lead) setOverFor(held.lead);
  }

  const saysOf = (name: string, { cores, gb }: Uses) => `${name}: ${cores === null ? '' : `${cores.toFixed(1)} ${t('resources.cores')}, `}${gb.toFixed(1)} ${t('resources.gb')}`;
  const openSession = (session: string) => go.openTab('sessions', { session });
  const outside = sample.outsidePrograms;
  const rest = outside?.rest ? { programs: outside.rest.programs, uses: usesOf(outside.rest, sample.mac) } : null;
  const shown = facts.programs.filter(({ key }) => held.programs.some((place) => place.key === key)).length;
  const hidden = facts.programs.length - shown + (rest?.programs ?? 0);
  const HEADING = 'text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]';

  const answerAt = (area: Answer['area'], left = 0) => (answer?.area !== area ? null : (
    <div data-testid="computer-heaviest" className={cn('pointer-events-none absolute', SLIDE, answer.place.isOver && 'text-center')} style={{ left: left + answer.place.left, top: answer.place.top, width: ANSWER_WIDTH }}>
      <p className="whitespace-nowrap text-title leading-title font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{own('heaviest')}</p>
      {answer.session ? <Button size="sm" variant="fill" className="pointer-events-auto mt-2" onClick={() => openSession(answer!.session!)}>{own('openSession')}</Button> : null}
    </div>
  ));

  return (
    <div className={cn('relative flex-1 border-t border-[color:var(--color-divider)] px-8 text-body leading-body tabular-nums text-[color:var(--color-text-secondary)]', LOWEST)}>
      <div ref={stand} data-testid="computer-glance" className="absolute inset-x-8 inset-y-0">
        {drawn === null ? null : (
          <>
            {facts.sessions.length === 0 ? null : (
              <div
                className="absolute inset-y-0"
                style={{ left: 0, width: drawn.widths.sessionsRoom }}
                onPointerEnter={() => setPointed(true)}
                onPointerLeave={() => setPointed(false)}
              >
                {drawn.widths.sessions.map((at) => ({ at, of: facts.sessions.find(({ session }) => session.key === at.key)! })).map(({ at, of }) => (
                  <SessionColumns key={of.session.key} of={of} at={at} places={held.kinds[of.session.key] ?? []} heights={drawn.heights} nowMs={nowMs} saysOf={saysOf}
                    onOpenSession={() => openSession(of.session.key)}
                    onUnfold={() => {
                      setPressed(new Set([...[...pressed].filter((key) => key !== of.session.key), of.session.key]));
                      setTurn(0);
                    }} />
                ))}
                {answerAt('sessions')}
                {drawn.widths.moreSessions === 0 ? null : (
                  <Button size="sm" variant="ghost" data-testid="computer-more-sessions" className={cn('absolute top-3.5', SLIDE)} style={{ left: drawn.widths.moreAt }} onClick={() => setTurn(turn + 1)}>{own('moreSessions', { count: drawn.widths.moreSessions })}</Button>
                )}
              </div>
            )}
            {facts.sessions.length === 0 ? null : <i aria-hidden className={cn('absolute inset-y-0 w-px bg-[color:var(--color-divider)]', SLIDE)} style={{ left: drawn.widths.right.left - drawn.widths.gap / 2 }} />}
            <section aria-label={t(side === 'disk' ? 'resources.disk' : 'resources.programs')} className={cn('absolute inset-y-0', SLIDE)} style={{ left: drawn.widths.right.left, width: drawn.widths.right.width }}>
              <div className="absolute inset-x-0 top-4 z-10 flex h-7 items-center gap-2">
                <h2 ref={heading} tabIndex={-1} className={cn(HEADING, 'outline-hidden')}>{t(side === 'disk' ? 'resources.disk' : 'resources.programs')}</h2>
                {side === 'columns' && hidden === 0 ? null : (
                  <button ref={more} type="button" data-testid="computer-more-programs" aria-expanded={side !== 'columns'} onClick={() => turnTo(side === 'columns' ? 'programs' : 'columns')}
                    className={cn('flex h-7 items-center gap-1.5 rounded-chip px-1.5 transition-colors duration-[var(--motion-fast)] hover:bg-[color:var(--color-overlay-1)] active:bg-[color:var(--color-overlay-2)]', PRESS)}>
                    {side === 'disk' ? own('close') : own(side === 'programs' ? 'programCount' : 'morePrograms', { count: side === 'programs' ? shown + hidden : hidden })}
                    <ChevronDown aria-hidden className={cn('size-3.5', side !== 'columns' && 'rotate-180')} />
                  </button>
                )}
                {side === 'disk' ? null : (
                  <span className="ml-auto flex items-center gap-5 whitespace-nowrap">
                    {side === 'programs' ? <Key ink={OUTSIDE_INKS.gb}>{t('resources.memory')}</Key> : null}
                    <Key ink={OUTSIDE_INKS.cores}>{`${t('resources.cpu')} ${t('resources.cores')}`}</Key>
                    {side === 'columns' ? <Key ink={OUTSIDE_INKS.gb}>{`${t('resources.memory')} ${t('resources.gb')}`}</Key> : null}
                  </span>
                )}
              </div>
              {side === 'programs' ? <ProgramList programs={facts.programs} rest={rest} width={drawn.widths.right.width} height={box!.height} nowMs={nowMs} /> : null}
              {side === 'disk' ? <div data-testid="computer-disk" className="settings-section-in scrollbar-subtle absolute inset-x-0 bottom-5 top-16 overflow-y-auto"><div className="max-w-140"><DiskMeter run={disk} /><DiskBlock monitor={monitor} run={disk} /></div></div> : null}
              {side === 'columns' ? (
                <div className="settings-section-in absolute inset-0">
                  {held.programs.map(({ key }, index) => {
                    const facing = facts.programs.find((each) => each.key === key);
                    if (!facing) return null;
                    const { left, unit, bar } = columnAt(drawn.widths.right.width, held.programs.length, index);
                    return (
                      <Column key={key} id={key} left={left} width={unit} bar={bar} ground={drawn.heights.programsGround} full={drawn.heights.full} uses={facing.uses} inks={OUTSIDE_INKS} says={saysOf(nameOf(facing.program), facing.uses)} onPress={() => turnTo('programs')}>
                        <ProgramIcon program={facing.program} />
                      </Column>
                    );
                  })}
                  <Ground left={0} top={drawn.heights.programsGround} width={drawn.widths.right.width} />
                  {answerAt('programs')}
                  {facts.agents.length === 0 ? null : (
                    <>
                      <h2 className={cn('absolute left-0 flex h-7 items-center gap-2', HEADING, SLIDE)} style={{ top: drawn.heights.agentsHead, width: drawn.widths.right.width }}>
                        <span className="truncate">{own('elsewhere')}</span>
                        {facts.agents.length > agents.length ? <Button size="sm" variant="ghost" data-testid="computer-more-agents" className="flex-none" onClick={() => setAgentTurn(agentTurn + 1)}>{own('morePrograms', { count: facts.agents.length - agents.length })}</Button> : null}
                      </h2>
                      {agents.map(({ key }, index) => {
                        const facing = facts.agents.find((each) => each.key === key);
                        if (!facing) return null;
                        const { left, unit, bar } = columnAt(drawn.widths.agents, agents.length, index);
                        const folder = facing.agent.folder.join('/') || t('resources.unnamedFolder');
                        const tool = t(`tool.${facing.agent.tool}`);
                        return (
                          <div key={key}>
                            <Column id={key} left={left} width={unit} bar={bar} ground={drawn.heights.agentsGround} full={drawn.heights.full} uses={facing.uses} inks={OUTSIDE_INKS} says={saysOf(`${tool}, ${folder}`, facing.uses)} isStop below={FOLDER_LINE}>
                              <AgentMark tool={facing.agent.tool} size="title" />
                            </Column>
                            <span className={cn('absolute truncate px-1 text-center text-[color:var(--color-text-primary)]', SLIDE)} style={{ left, width: unit, top: drawn.heights.agentsGround + 46 }} title={folder}>{folder}</span>
                          </div>
                        );
                      })}
                      <Ground left={0} top={drawn.heights.agentsGround} width={drawn.widths.agents} />
                      {answerAt('agents')}
                    </>
                  )}
                  {offered ? <DiskDoor disk={offered} onOpen={() => turnTo('disk')} at={{ left: drawn.widths.right.width - drawn.widths.door, width: drawn.widths.door, ...drawn.heights.door }} /> : null}
                </div>
              ) : null}
            </section>
          </>
        )}
      </div>
    </div>
  );
}

/** What this computer does now, on one page: who holds the CPU and the memory, and what runs, as columns on one scale. */
export function Overview({ monitor, side, onSide }: { monitor: Monitor; side: Side; onSide: (side: Side) => void }) {
  const t = useTranslations('workStatus');
  const { load } = monitor;
  const { latest, withCores, isStale } = useLastSamples(monitor);
  const told = useThisComputer(false);
  const sessions = useMemo(() => monitor.sessions.filter((session) => session.endedAtMs === null), [monitor.sessions]);
  const facts = useMemo(() => latest && factsOf(latest, sessions), [latest, sessions]);

  if (load.status === 'off') {
    return (
      <div data-testid="computer-off" className="px-8 pt-5 text-body leading-body">
        <p className="text-title leading-title font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t('load.off')}</p>
        <p className="mt-1.5 text-[color:var(--color-text-secondary)]">{t('reads.load.caption')}</p>
        <Button size="md" variant="primary" className="mt-4" onClick={() => writeLoadRead(true)}>{t('reads.turnOn')}</Button>
      </div>
    );
  }
  const hasFailed = load.status === 'failed' || isStale;
  const dim = latest !== null && (hasFailed || load.namesGone);
  return (
    <div data-testid="computer-overview" className="scrollbar-subtle flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="relative flex-none px-8 pt-5">
        {hasFailed ? <p className="absolute right-8 top-5 text-body leading-body text-[color:var(--color-text-tertiary)]">{t('tower.failed')}</p> : null}
        <LoadBar measure="cores" sample={latest?.mac?.cpuCores === null ? (withCores ?? withToldCores(latest, told)) : latest} sessions={sessions} dim={dim} />
        <LoadBar measure="gb" sample={latest} sessions={sessions} dim={dim} />
      </div>
      <div className={cn('flex flex-1 flex-col', dim && 'opacity-55')}>
        {latest && facts ? <LowerPart sample={latest} facts={facts} monitor={monitor} side={side} onSide={onSide} /> : (
          <div className={cn('flex-1 border-t border-[color:var(--color-divider)] px-8 pt-4', LOWEST)}>
            <h2 className="flex h-7 items-center text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t('resources.programs')}</h2>
          </div>
        )}
      </div>
      <CleanupSeat />
    </div>
  );
}
