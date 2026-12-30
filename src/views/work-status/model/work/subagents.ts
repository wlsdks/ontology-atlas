import type { OpenAsk, TalkLine, TalkTurn, TalkView } from '@/shared/contract/task-asks';
import type { RunningSubagent } from '@/shared/lib/work-status/signals/running-board';

/** What the conversation tells of one subagent: each of its steps names it. */
export interface HeardSubagent {
  id: string;
  /** What kind of agent it is. */
  type: string | null;
  /** The turn of its newest step. */
  turn: string | null;
  beganAtMs: number | null;
  lastAtMs: number | null;
  /** A step of it runs now. */
  isInStep: boolean;
}

/** `unsure`: its steps were heard, and nothing says whether it is done. */
export type SubagentDoes = 'waits' | 'works' | 'quiet' | 'unsure' | 'done';

export interface SubagentRow {
  key: string;
  /** Under which the conversation holds its steps; `null` where none of them can be opened. */
  id: string | null;
  /** The work it was given, else what kind of agent it is. */
  name: string;
  does: SubagentDoes;
  step: RunningSubagent['step'];
  beganAtMs: number | null;
  /** When its question, its silence or its end began. */
  sinceMs: number | null;
}

export interface HeardSubagents {
  subagents: readonly HeardSubagent[];
  /** The lines that say what work was handed out, by their id. */
  handedOut: ReadonlyMap<string, string>;
  lastTurn: string | null;
  isTurnOpen: boolean;
  /** Which of them ask the person something, and since when. */
  asking: ReadonlyMap<string, number | null>;
}

const msOf = (moment: string | null): number | null => (moment === null ? null : Date.parse(moment));
const newer = (one: number | null, other: number | null) => (one === null ? other : other === null ? one : Math.max(one, other));

function heardIn(lines: readonly TalkLine[]): Pick<HeardSubagents, 'subagents' | 'handedOut'> {
  const subagents = new Map<string, HeardSubagent>();
  const handedOut = new Map<string, string>();
  for (const { id, turn, saidAt, body } of lines) {
    if (body.kind !== 'step') continue;
    const { helper, does, description } = body.step;
    if (does === 'agent' && helper === null && description) handedOut.set(id, description);
    if (helper === null) continue;
    const [began, ended] = [msOf(body.startedAt ?? saidAt), msOf(body.endedAt)];
    const before = subagents.get(helper.id);
    subagents.set(helper.id, {
      id: helper.id,
      type: helper.name ?? before?.type ?? null,
      turn: turn ?? before?.turn ?? null,
      beganAtMs: before?.beganAtMs ?? began,
      lastAtMs: newer(before?.lastAtMs ?? null, newer(began, ended)),
      isInStep: before?.isInStep === true || body.state === 'runs',
    });
  }
  return { subagents: [...subagents.values()], handedOut };
}

const askingOf = (asks: readonly OpenAsk[]) => new Map(asks.flatMap(({ helper, askedAt }) => (helper ? [[helper.id, msOf(askedAt)] as const] : [])));

/** Reads the same conversation again and again; the answer stays the same object until something it holds changed. */
export function createHeardSubagents(): (talk: Pick<TalkView, 'lines' | 'turns' | 'asks'>) => HeardSubagents {
  let held: { lines: readonly TalkLine[]; turns: readonly TalkTurn[]; asks: readonly OpenAsk[]; said: string; heard: HeardSubagents } | null = null;
  return ({ lines, turns, asks }) => {
    if (held && held.lines === lines && held.turns === turns && held.asks === asks) return held.heard;
    const turn = turns.at(-1);
    const heard: HeardSubagents = { ...heardIn(lines), lastTurn: turn?.id ?? null, isTurnOpen: turn !== undefined && turn.ended === null, asking: askingOf(asks) };
    const said = JSON.stringify([heard.subagents, [...heard.handedOut], heard.lastTurn, heard.isTurnOpen, [...heard.asking]]);
    held = { lines, turns, asks, said, heard: held?.said === said ? held.heard : heard };
    return held.heard;
  };
}

/** Each text may be the beginning of the other: both are cut, at lengths of their own. */
const isSameWork = (one: string, other: string): boolean => {
  const [short, long] = [one, other].map((text) => text.replace(/…$/, '').trim()).sort((a, b) => a.length - b.length) as [string, string];
  return short !== '' && long.startsWith(short);
};

/** Which line handed a running subagent its work. Two lines with the same words tell nothing. */
export function handedBy({ handedOut }: Pick<HeardSubagents, 'handedOut'>, task: string | null): string | null {
  if (task === null) return null;
  const lines = [...handedOut].filter(([, words]) => isSameWork(words, task));
  return lines.length === 1 ? lines[0]![0] : null;
}

export interface SubagentsNow {
  /** `null` while the list that tells who runs is not read. */
  running: readonly RunningSubagent[] | null;
  readAtMs: number;
}

const ORDER: Record<SubagentDoes, number> = { waits: 0, works: 1, quiet: 1, unsure: 1, done: 2 };

/** Those that run, and those of the newest turn that are done. `handed`: which line gave each its work, as far as it was seen while it ran. */
export function subagentRows(heard: HeardSubagents | null, { running, readAtMs }: SubagentsNow, handed: ReadonlyMap<string, string>): SubagentRow[] {
  const listed = new Set((running ?? []).flatMap(({ id }) => id ?? []));
  const told = new Set(heard?.subagents.map(({ id }) => id));
  const now = (running ?? []).map((one): SubagentRow => {
    const asks = one.state === 'waiting' || (one.id !== null && heard?.asking.has(one.id) === true);
    const does = asks ? 'waits' : one.state === 'quiet' ? 'quiet' : 'works';
    const askedAtMs = one.id === null ? null : (heard?.asking.get(one.id) ?? null);
    return { key: one.id ?? `number ${one.number}`, id: one.id !== null && told.has(one.id) ? one.id : null, name: one.task ?? one.type, does, step: one.step, beganAtMs: one.startedAtMs, sinceMs: asks ? (askedAtMs ?? one.sinceMs) : does === 'quiet' ? one.sinceMs : null };
  });
  const others = (heard?.subagents ?? []).filter(({ id, turn }) => !listed.has(id) && turn === heard!.lastTurn).map((one): SubagentRow => {
    const asks = heard!.asking.has(one.id);
    // The list is read every few seconds: one that began since is not in it yet.
    const isKnownGone = running !== null && one.lastAtMs !== null && readAtMs > one.lastAtMs;
    const does = asks ? 'waits' : one.isInStep && heard!.isTurnOpen ? 'works' : isKnownGone || !heard!.isTurnOpen ? 'done' : 'unsure';
    return { key: one.id, id: one.id, name: heard!.handedOut.get(handed.get(one.id) ?? '') ?? one.type ?? '', does, step: null, beganAtMs: one.beganAtMs, sinceMs: asks ? heard!.asking.get(one.id)! : does === 'done' ? one.lastAtMs : null };
  });
  const at = ({ does, beganAtMs, sinceMs }: SubagentRow) => (does === 'done' ? -(sinceMs ?? 0) : (beganAtMs ?? Infinity));
  return [...now, ...others].sort((one, other) => ORDER[one.does] - ORDER[other.does] || at(one) - at(other));
}
