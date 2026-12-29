import type { AgentElsewhere, LoadGroup, LoadRead, OutsideProgram } from '@/shared/lib/work-status/tauri-work-status';
import { gigabytes, type MonitorSession } from '@/widgets/work-monitor';

import { heightsOf, NO_REACH, openSessionsOf, reachAfter, shareOf, widthsOf, type Heights, type Reach, type Widths } from './glance-layout';

export interface Uses {
  /** `null`: not read, as in the first sample after the page was hidden. Never told as 0. */
  cores: number | null;
  gb: number;
  /** Of all the cores and of all the memory of this computer. */
  coresShare: number | null;
  gbShare: number;
}
export const UNUSED: Uses = { cores: 0, gb: 0, coresShare: 0, gbShare: 0 };

/** Below this a figure reads 0.0. */
export const NOTHING = 0.05;
const QUIET_AFTER_MS = 10 * 60_000;
/** The scale comes down, and an empty place is taken, only after this long. */
const HOLD_MS = 60_000;
/** Another leads only after this many readings, so the answer does not jump with every one. */
const READINGS_TO_LEAD = 3;
const COMMANDS_SHOWN = 4;

export const usesOf = ({ cpuCores, memoryBytes }: { cpuCores: number | null; memoryBytes: number }, mac: LoadRead['mac']): Uses => ({
  cores: cpuCores,
  gb: gigabytes(memoryBytes),
  coresShare: cpuCores === null ? null : cpuCores / Math.max(1, mac?.coreCount ?? Infinity),
  gbShare: memoryBytes / Math.max(1, mac?.memoryTotalBytes ?? Infinity),
});
const isNothing = ({ cores, gb }: Uses) => (cores ?? 0) < NOTHING && gb < NOTHING;

type Session = MonitorSession;
export type Command = MonitorSession['agent']['background'][number];

export interface SessionFacts {
  session: Session;
  /** All it uses; `null` where its programs were not read. */
  total: Uses | null;
  /** By what it runs, the heaviest first. */
  kinds: readonly { key: string; group: LoadGroup; uses: Uses }[];
  /** The oldest first. */
  commands: readonly Command[];
  moreCommands: number;
  /** Since when it does nothing and waits for nobody; `null` for any other. */
  quietSinceMs: number | null;
}

export interface ProgramFacts {
  key: string;
  program: OutsideProgram;
  uses: Uses;
}

interface AgentFacts {
  key: string;
  agent: AgentElsewhere;
  uses: Uses;
}

/** What one reading says for this page, apart from where it stands. Each list has the heaviest first, as Rust told it. */
export interface Facts {
  /** Whether the reading has CPU figures; the first of a run has none. */
  isWhole: boolean;
  sessions: readonly SessionFacts[];
  programs: readonly ProgramFacts[];
  agents: readonly AgentFacts[];
  /** Who holds the largest share of this computer, and for a session what it runs that holds most. */
  heaviest: string | null;
}

/** One program over many readings: its app, else the plain word it goes by, else its name; each kind apart, since an app and a name may read alike. */
export const programKey = ({ app, plain, name }: OutsideProgram): string => (app !== null ? `app:${app}` : plain !== null ? `plain:${plain}` : `name:${name}`);
const agentKey = ({ tool, folder }: Pick<AgentElsewhere, 'tool' | 'folder'>) => `${tool}:${folder.join('/')}`;

export const leadOf = {
  session: (session: string, kind: string) => `session:${session}:${kind}`,
  program: (key: string) => `program:${key}`,
  agent: (key: string) => `agent:${key}`,
};

function quietSince({ agent }: Session): number | null {
  if (agent.state !== 'quiet' && agent.state !== 'finished' && agent.state !== 'idle') return null;
  return agent.line.kind === 'finished' ? agent.line.endedAtMs : agent.lastSignAtMs;
}

export function factsOf(sample: LoadRead, sessions: readonly Session[]): Facts {
  const uses = (load: { cpuCores: number | null; memoryBytes: number }) => usesOf(load, sample.mac);
  const of = sessions.map((session): SessionFacts => {
    const load = session.agent.pid === null ? undefined : sample.sessions[session.agent.pid];
    const commands = session.agent.background.toSorted((a, b) => a.step.startedAtMs - b.step.startedAtMs);
    const kinds = (load?.groups ?? []).map((group) => ({ key: group.tool, group, uses: uses(group) }));
    return {
      session,
      total: load ? uses(load) : null,
      kinds: kinds.filter((kind, index) => index === 0 || !isNothing(kind.uses)),
      commands: commands.slice(0, COMMANDS_SHOWN),
      moreCommands: Math.max(0, commands.length - COMMANDS_SHOWN),
      quietSinceMs: quietSince(session),
    };
  });
  const programs = (sample.outsidePrograms?.programs ?? []).map((program) => ({ key: programKey(program), program, uses: uses(program) }));
  const agents = (sample.outsidePrograms?.agents ?? [])
    .map((agent) => ({ key: agentKey(agent), agent, uses: uses(agent.load) }))
    .filter((each) => (each.uses.cores ?? 0) >= NOTHING || each.uses.gb >= 0.1)
    .sort((a, b) => shareOf(b.uses) - shareOf(a.uses));
  const named = (who: LoadRead['weights'][number]['who']): string | null => {
    if (who.kind === 'agent') return leadOf.agent(agentKey(who));
    if (who.kind === 'program') {
      const program = programs.find((each) => each.program.name === who.name && each.program.app === who.app);
      return program ? leadOf.program(program.key) : null;
    }
    const facts = of.find(({ session }) => session.agent.pid === who.pid);
    return facts?.kinds[0] ? leadOf.session(facts.session.key, facts.kinds[0].key) : null;
  };
  let heaviest: string | null = null;
  for (const { who, share } of sample.weights) {
    if (share < 0.01) break;
    heaviest = named(who);
    if (heaviest !== null) break;
  }
  return { isWhole: sample.mac?.cpuCores != null, sessions: of, programs, agents, heaviest };
}

/** One place in a row. Who left it keeps it empty for a minute, and nobody else moves. */
export interface Place {
  key: string;
  goneMs: number | null;
}

/** The places after a reading: `ranked` is who is there, `room` how many stand, `must` who stands in any case. */
export function keepPlaces(places: readonly Place[], ranked: readonly string[], room: number, nowMs: number, must: string | null = null): readonly Place[] {
  const there = new Set(ranked);
  const kept = places.slice(0, room).map(({ key, goneMs }): Place => ({ key, goneMs: there.has(key) ? null : (goneMs ?? nowMs) }));
  const standing = new Set(kept.map(({ key }) => key));
  const waiting = ranked.filter((key) => !standing.has(key));
  const filled = kept.map((place) => {
    if (place.goneMs === null || nowMs - place.goneMs < HOLD_MS || waiting.length === 0) return place;
    return { key: waiting.shift()!, goneMs: null };
  });
  while (filled.length < room && waiting.length > 0) filled.push({ key: waiting.shift()!, goneMs: null });
  if (must !== null && waiting.includes(must)) filled.push({ key: must, goneMs: null });
  return filled;
}

interface Peak extends Reach {
  atMs: number;
}

/** What the page holds from reading to reading, so that nothing moves but the columns. */
export interface Held {
  sample: LoadRead | null;
  isWhole: boolean;
  /** For which sessions and which width `open` was worked out. */
  openFor: string;
  open: readonly string[];
  kinds: Readonly<Record<string, readonly Place[]>>;
  programs: readonly Place[];
  agents: readonly Place[];
  lead: string | null;
  challenger: { key: string; readings: number } | null;
  peaks: readonly Peak[];
  /** The share each area's scale reaches to. */
  reach: Reach;
}

export const NOTHING_HELD: Held = { sample: null, isWhole: false, openFor: '', open: [], kinds: {}, programs: [], agents: [], lead: null, challenger: null, peaks: [], reach: NO_REACH };

function leadAfter({ lead, challenger }: Held, { heaviest }: Facts, isStillThere: boolean): Pick<Held, 'lead' | 'challenger'> {
  if (heaviest === null || heaviest === lead) return { lead: heaviest === null && !isStillThere ? null : lead, challenger: null };
  if (lead === null || !isStillThere) return { lead: heaviest, challenger: null };
  const readings = challenger?.key === heaviest ? challenger.readings + 1 : 1;
  return readings >= READINGS_TO_LEAD ? { lead: heaviest, challenger: null } : { lead, challenger: { key: heaviest, readings } };
}

interface Asked {
  sample: LoadRead;
  facts: Facts;
  width: number;
  nowMs: number;
  /** Folded sessions a person opened. */
  pressed: ReadonlySet<string>;
  isPointed: boolean;
}

const max = (of: readonly number[]) => Math.max(0, ...of);
const isGone = (key: string, facts: Facts) =>
  !facts.programs.some((each) => leadOf.program(each.key) === key) && !facts.agents.some((each) => leadOf.agent(each.key) === key) &&
  !facts.sessions.some(({ session, kinds }) => kinds.some((kind) => leadOf.session(session.key, kind.key) === key));

/** What stands after `asked`, or `before` itself where nothing changed. */
export function holdGlance(before: Held, { sample, facts, width, nowMs, pressed, isPointed }: Asked): Held {
  const isNew = sample !== before.sample;
  const folding = facts.sessions.map(({ session, total, commands, quietSinceMs }) => ({
    key: session.key,
    isQuiet: commands.length === 0 && quietSinceMs !== null && nowMs - quietSinceMs >= QUIET_AFTER_MS,
    share: total === null ? 0 : shareOf(total),
  }));
  const openFor = [width, ...folding.map(({ key, isQuiet }) => `${key}${isQuiet ? '-' : '+'}${pressed.has(key) ? '!' : ''}`)].join(' ');
  // Only a session that came or left may move the others under the pointer.
  const isHeldByPointer = isPointed && before.openFor.replaceAll(/[+-]/g, '') === openFor.replaceAll(/[+-]/g, '');
  const reopens = openFor !== before.openFor && !isHeldByPointer;
  if (!isNew && !reopens) return before;

  const open = reopens || (facts.isWhole && !before.isWhole) ? openSessionsOf(folding, pressed, width) : before.open;
  const keys = folding.map(({ key }) => key);
  const { rooms } = widthsOf(keys, new Set(open), width);
  // The first reading has no CPU figures, so its order is not the one to keep.
  const base: Held = facts.isWhole && !before.isWhole ? { ...before, kinds: {}, programs: [], agents: [], lead: null } : before;
  const led = isNew ? leadAfter(base, facts, base.lead !== null && !isGone(base.lead, facts)) : base;
  const mustOf = (kind: 'program' | 'agent') => (led.lead?.startsWith(`${kind}:`) ? led.lead.slice(kind.length + 1) : null);
  const kinds = Object.fromEntries(facts.sessions.map((each) => [each.session.key, keepPlaces(base.kinds[each.session.key] ?? [], each.kinds.map(({ key }) => key), rooms.kinds, nowMs)]));
  const programs = keepPlaces(base.programs, facts.programs.map(({ key }) => key), rooms.programs, nowMs, mustOf('program'));
  const agents = keepPlaces(base.agents, facts.agents.map(({ key }) => key), rooms.agents, nowMs, mustOf('agent'));

  const reachIn = (places: readonly Place[], of: readonly { key: string; uses: Uses }[]) => max(places.map(({ key }) => shareOf(of.find((each) => each.key === key)?.uses ?? UNUSED)));
  const peak: Peak = {
    atMs: nowMs,
    sessions: max(facts.sessions.map((each) => (open.includes(each.session.key) ? reachIn(kinds[each.session.key]!, each.kinds) : each.total ? shareOf(each.total) : 0))),
    programs: reachIn(programs, facts.programs),
    // Those past the row stand in it at a press.
    agents: max(facts.agents.map((each) => shareOf(each.uses))),
  };
  const peaks = [...base.peaks.filter(({ atMs }) => nowMs - atMs < HOLD_MS), peak];
  return { ...led, sample, isWhole: before.isWhole || facts.isWhole, openFor, open, kinds, programs, agents, peaks, reach: reachAfter(base.reach, peaks) };
}

const sessionOfLead = (lead: string, facts: Facts) => facts.sessions.find(({ session }) => lead.startsWith(`session:${session.key}:`))?.session.key ?? null;

export interface Stage {
  widths: Widths;
  heights: Heights;
}

export function stageOf(held: Held, facts: Facts, box: { width: number; height: number }, over: Reach, turn = 0): Stage {
  const open = new Set(held.open);
  const widths = widthsOf(facts.sessions.map(({ session }) => session.key), open, box.width, sessionOfLead(held.lead ?? '', facts), turn);
  const standing = new Set(widths.sessions.map(({ key }) => key));
  const commands = max(facts.sessions.map((each) => (standing.has(each.session.key) && open.has(each.session.key) ? each.commands.length : 0)));
  return { widths, heights: heightsOf(box, held.reach, { commands, hasSessions: facts.sessions.length > 0 }, over) };
}

/** The agents of other folders that stand now: those held, or, a press further, the next that have no room beside them. */
export function agentsAtTurn(held: Held, facts: Facts, room: number, turn: number): readonly Place[] {
  const others = facts.agents.filter(({ key }) => !held.agents.some((place) => place.key === key));
  const at = (turn % (1 + Math.ceil(others.length / room))) - 1;
  return at < 0 ? held.agents : others.slice(at * room, (at + 1) * room).map(({ key }) => ({ key, goneMs: null }));
}
