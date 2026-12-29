import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useRowGlide } from '@/shared/lib/list-rows/use-row-glide';
import { useScreenEscape } from '@/shared/lib/overlays/escape-layers';
import { writeLoadRead } from '@/shared/lib/preferences/work-status-preferences';
import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';
import { Button } from '@/shared/ui';
import { AgentMark } from '@/shared/ui/marks/service-marks/agent-mark';
import { CleanupSeat, factsOf, leadOf, sumOf, useProgramName, useRoundAge, useShownReading, useToldFacts, type DiskRun, type Facts, type Monitor, type ProgramFacts } from '@/widgets/work-monitor';

import { holdGlance, NOTHING_HELD, sessionGroupsOf, type Held } from '../../model/glance';
import { splitOf } from '../../model/split';
import { DiskBar, DiskLine } from './DiskBar';
import { LoadBar } from './LoadBar';
import { ProgramIcon } from './program-icon';
import { Amounts, COLUMNS, GroupHead, PROGRAM_INK, Row, TOGETHER_INK } from './Row';
import { SessionRow, useSince } from './SessionRows';

/** Whether every program Rust named has a row, or only the heaviest. */
export type Side = 'glance' | 'programs';

/** Sessions show what they run while there are no more than these. */
const UNFOLDED_AT_MOST = 2;
const AGENTS_SHOWN = 5;

const Toggle = ({ isOpen, onPress, testId, name }: { isOpen: boolean; onPress: () => void; testId: string; name: string }) => {
  const own = useTranslations('thisComputer');
  const words = own(isOpen ? 'showLess' : 'showAll');
  return <Button size="sm" variant="ghost" data-testid={testId} aria-expanded={isOpen} aria-label={`${words}: ${name}`} onClick={onPress} className="whitespace-nowrap">{words}</Button>;
};

function LeftAge({ readAtMs, nowMs }: { readAtMs: number; nowMs: number }) {
  const own = useTranslations('thisComputer');
  const age = useRoundAge(readAtMs, nowMs);
  return <span data-testid="computer-left-age" className="whitespace-nowrap text-[color:var(--color-text-primary)]">{own('readAgo', { age })}</span>;
}

/** Who holds the CPU and the memory: a row each, all on one scale, and together what the bars above say. */
function Table({ facts, held, monitor, side, onSide, onLight, canOpen }: {
  facts: Facts;
  held: Held;
  monitor: Monitor;
  side: Side;
  onSide: (side: Side) => void;
  onLight: (key: string | null) => void;
  /** The sessions are those of now, and not of before the page was left. */
  canOpen: boolean;
}) {
  const t = useTranslations('workStatus');
  const own = useTranslations('thisComputer');
  const nameOf = useProgramName();
  const since = useSince();
  const { nowMs, go } = monitor;
  const [folds, setFolds] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [isQuietOpen, setQuietOpen] = useState(false);
  const [areAgentsOpen, setAgentsOpen] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const showsAll = side === 'programs';
  useScreenEscape(showsAll, () => onSide('glance'));

  const { active, quiet } = sessionGroupsOf(facts.sessions, nowMs);
  const reach = held.reach || 1;
  const lead = facts.isWhole ? held.lead : null;
  const lit = { reach, onLight };
  const sum = (rows: Parameters<typeof sumOf>[0]) => sumOf(rows, facts);
  const usesOf = ({ uses }: { uses: Facts['system'] | null }) => uses;

  const programs = new Map((facts.programs ?? []).map((program) => [program.key, program]));
  const rowsOf = (keys: readonly string[]) => keys.map((key) => programs.get(key)).filter((program): program is ProgramFacts => program !== undefined);
  const beside = rowsOf(held.others);
  const shown = [...rowsOf(held.standing), ...(showsAll ? beside : [])];
  const together = [...(showsAll ? [] : beside.map(usesOf)), facts.rest?.uses ?? null];
  const others = (showsAll ? 0 : beside.length) + (facts.rest?.programs ?? 0);
  const canUnfold = beside.length > 0;

  const agents = areAgentsOpen ? facts.agents : facts.agents.slice(0, AGENTS_SHOWN);
  const agentsBeside = facts.agents.slice(agents.length);
  useRowGlide(list, [active, quiet].map((group) => group.map(({ session }) => session.key).join(' ')).concat(shown.map(({ key }) => key).join('\0'), agents.map(({ key }) => key).join('\0')).join('|'));

  const sessionRow = (of: Facts['sessions'][number], lights: string) => {
    const { key } = of.session;
    const isOpen = folds.get(key) ?? facts.sessions.length <= UNFOLDED_AT_MOST;
    return (
      <SessionRow key={key} {...lit} of={of} lights={lights} isLead={lead === leadOf.session(key)} isOpen={isOpen} nowMs={nowMs}
        onToggle={() => setFolds(new Map(folds).set(key, !isOpen))} onOpenSession={() => { if (canOpen) go.openTab('sessions', { session: key }); }} />
    );
  };
  const leads = <span data-testid="computer-heaviest" className="text-[color:var(--color-text-primary)]">{own('heaviest')}</span>;
  const heads = { sessions: facts.sessions.length > 0, agents: facts.agents.length > 0 };
  const youngest = Math.max(...quiet.map(({ quietSinceMs }) => quietSinceMs ?? 0));
  return (
    <div ref={list} data-testid="computer-table" className="relative pb-6 text-body leading-body tabular-nums">
      {heads.sessions ? (
        <section aria-label={own('sessions')}>
          <GroupHead id="head:sessions" name={own('sessions')} isFirst sum={sum(facts.sessions.map(usesOf))} />
          {active.map((of) => sessionRow(of, of.session.key))}
          {quiet.length === 0 ? null : (
            <>
              <Row {...lit} id="quiet" lights="quiet" size="program" testId="computer-quiet" uses={sum(quiet.map(usesOf))} ink="var(--work-session-more)"
                sign={<span className="grid size-5.5 place-items-center rounded-chip bg-[color:var(--color-overlay-2)] text-label text-[color:var(--color-text-tertiary)]">{quiet.length}</span>}
                name={<span className="block truncate">{own('quietSessions')}</span>} does={own('quietFor', { age: since(youngest, nowMs) })}
                action={<Toggle testId="computer-quiet-toggle" name={own('quietSessions')} isOpen={isQuietOpen} onPress={() => setQuietOpen(!isQuietOpen)} />} />
              {isQuietOpen ? quiet.map((of) => sessionRow(of, 'quiet')) : null}
            </>
          )}
        </section>
      ) : null}
      {heads.agents ? (
        <section aria-label={own('elsewhere')}>
          <GroupHead id="head:agents" name={own('elsewhere')} isFirst={!heads.sessions} sum={sum(facts.agents.map(usesOf))} />
          {agents.map(({ key, agent, uses }) => {
            const folder = agent.folder.join('/') || t('resources.unnamedFolder');
            return (
              <Row key={key} {...lit} id={`agent:${key}`} lights="elsewhere" size="program" testId="computer-agent" uses={uses} ink={PROGRAM_INK}
                sign={<AgentMark tool={agent.tool} size="control" />} name={<span title={folder} className="block truncate">{folder}</span>} does={lead === leadOf.agent(key) ? leads : t(`tool.${agent.tool}`)} />
            );
          })}
          {facts.agents.length > AGENTS_SHOWN ? (
            <Row {...lit} id="agents:rest" lights="elsewhere" size="program" testId="computer-agents-rest" uses={areAgentsOpen ? null : sum(agentsBeside.map(usesOf))} ink={TOGETHER_INK}
              name={<span className="text-[color:var(--color-text-tertiary)]">{areAgentsOpen ? null : own('morePrograms', { count: agentsBeside.length })}</span>}
              action={<Toggle testId="computer-more-agents" name={own('elsewhere')} isOpen={areAgentsOpen} onPress={() => setAgentsOpen(!areAgentsOpen)} />} />
          ) : null}
        </section>
      ) : null}
      {facts.programs === null ? null : (
        <section aria-label={t('resources.programs')}>
          <GroupHead id="head:programs" name={t('resources.programs')} isFirst={!heads.sessions && !heads.agents} sum={sum([...facts.programs.map(usesOf), facts.rest?.uses ?? null])} />
          {shown.map(({ key, program, uses }) => (
            <Row key={key} {...lit} id={`program:${key}`} lights="programs" size="program" testId="computer-program" uses={uses} ink={PROGRAM_INK}
              sign={<ProgramIcon program={program} />} name={<span title={nameOf(program)} className="block truncate">{nameOf(program)}</span>} does={lead === leadOf.program(key) ? leads : null} />
          ))}
          {others === 0 && !canUnfold ? null : (
            <Row {...lit} id="programs:rest" lights="programs" size="program" testId="computer-programs-rest" uses={others === 0 ? null : sum(together)} ink={TOGETHER_INK}
              name={<span className="block truncate text-[color:var(--color-text-tertiary)]">{others === 0 ? null : t('resources.otherPrograms', { count: others })}</span>}
              action={canUnfold ? <Toggle testId="computer-more-programs" name={t('resources.programs')} isOpen={showsAll} onPress={() => onSide(showsAll ? 'glance' : 'programs')} /> : null} />
          )}
        </section>
      )}
      <section aria-label={t('resources.system')} data-testid="computer-system" data-glide="system" title={t('resources.system')} onPointerEnter={() => onLight('system')} onPointerLeave={() => onLight(null)}
        className={cn(COLUMNS, 'relative -mx-2.5 mt-3 h-8 rounded-chip px-2.5 transition-colors duration-[var(--motion-fast)] hover:bg-[color:var(--color-overlay-1)]')}>
        <h2 className="truncate text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{facts.programs === null ? t('resources.system') : t('resources.macos')}</h2>
        <span />
        <Amounts uses={facts.system} reach={reach} ink={TOGETHER_INK} />
        <span />
      </section>
    </div>
  );
}

/** The bars over the rows, and beneath them the rows or what is said before there are any. */
function Frame({ bars, disk, children }: { bars: ReactNode; disk: ReactNode; children: ReactNode }) {
  return (
    <div data-testid="computer-overview" className="scrollbar-subtle flex min-h-0 flex-1 flex-col overflow-y-auto pt-6">
      <div className="flex flex-none flex-col gap-2.5 px-8">{bars}</div>
      <div className="flex-none px-8">{disk}</div>
      <div className="mt-5 flex-1 border-t border-[color:var(--color-divider)] px-8 pt-3">{children}</div>
    </div>
  );
}

function Reading() {
  const t = useTranslations('workStatus.resources');
  return <p role="status" data-testid="computer-reading" className="flex h-8 items-center text-body leading-body text-[color:var(--color-text-secondary)]">{t('reading')}</p>;
}

const NO_GROUPS = { active: [], quiet: [] };

/** The page before it is known which folder it reads by: what is known already, in its place. */
export function OverviewToCome() {
  const told = useToldFacts();
  return (
    <Frame disk={<div aria-hidden className="h-14.5" />} bars={<>{(['cores', 'gb'] as const).map((measure) => <LoadBar key={measure} measure={measure} split={told && splitOf(told, NO_GROUPS, measure)} dim={false} lit={null} />)}<DiskBar run={null} /></>}>
      <Reading />
    </Frame>
  );
}

const isCoreless = (sample: LoadRead | null) => sample !== null && (sample.mac?.cpuCores ?? null) === null;

/** What this computer does now, on one page: how full it is, and who holds it. */
export function Overview({ monitor, disk, side, onSide }: { monitor: Monitor; disk: DiskRun; side: Side; onSide: (side: Side) => void }) {
  const t = useTranslations('workStatus');
  const { load, nowMs } = monitor;
  const { shown, withCores, isStale, leftReadAtMs } = useShownReading(monitor);
  const told = useToldFacts();
  const [held, setHeld] = useState(NOTHING_HELD);
  const [lit, setLit] = useState<string | null>(null);
  const facts = useMemo(() => shown && factsOf(shown.sample, shown.sessions), [shown]);
  const before = useMemo(() => (shown && withCores && isCoreless(shown.sample) ? factsOf(withCores, shown.sessions) : null), [shown, withCores]);
  const now = shown && facts ? holdGlance(held, shown.sample, facts, nowMs) : held;
  if (now !== held) setHeld(now);

  if (load.status === 'off') {
    return (
      <div data-testid="computer-off" className="px-8 pt-5 text-body leading-body">
        <p className="text-title leading-title font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t('load.off')}</p>
        <p className="mt-1.5 text-[color:var(--color-text-secondary)]">{t('reads.load.caption')}</p>
        <Button size="md" variant="primary" className="mt-4" onClick={() => writeLoadRead(true)}>{t('reads.turnOn')}</Button>
      </div>
    );
  }
  const hasFailed = load.status === 'failed' || (isStale && leftReadAtMs === null);
  const dim = shown !== null && (hasFailed || load.namesGone || leftReadAtMs !== null);
  const splitAt = (from: Facts | null, measure: 'cores' | 'gb') => from && splitOf(from, sessionGroupsOf(from.sessions, nowMs), measure);
  return (
    <>
      <Frame disk={<DiskLine run={disk} monitor={monitor} />} bars={(
        <>
          <LoadBar measure="cores" split={splitAt(facts, 'cores') ?? splitAt(before, 'cores') ?? splitAt(told, 'cores')} dim={dim} lit={lit} />
          <LoadBar measure="gb" split={splitAt(facts, 'gb') ?? splitAt(told, 'gb')} dim={dim} lit={lit} />
          <DiskBar run={disk} />
        </>
      )}>
        {hasFailed ? <p role="status" className="mb-2 text-body leading-body text-[color:var(--color-text-secondary)]">{t('tower.failed')}</p> : null}
        {facts === null ? (hasFailed ? null : <Reading />) : (
          <div className="relative">
            {leftReadAtMs === null ? null : <div className="absolute right-0 top-0 z-10 flex h-8 items-center text-body leading-body"><LeftAge readAtMs={leftReadAtMs} nowMs={nowMs} /></div>}
            <div className={cn(dim && 'opacity-55')}>
              <Table facts={facts} held={now} monitor={monitor} side={side} onSide={onSide} onLight={setLit} canOpen={leftReadAtMs === null} />
            </div>
          </div>
        )}
      </Frame>
      <CleanupSeat />
    </>
  );
}
