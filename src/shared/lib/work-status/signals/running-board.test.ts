import { describe, expect, it } from 'vitest';
import type { AgentSessionRow, AgentStep, CommandLineRead, LeftAgent, LoadRead, SessionLoad, StepLine, SubagentRun, WorktreeActivity, WorktreeRow } from '../tauri-work-status';
import {
  EMPTY_RUNNING_MEMORY,
  RUNNING_GROUP_ORDER,
  boardAgents,
  pidOfAgentKey,
  plainPushRemote,
  commandsToRead,
  newestStepOf,
  rememberLoad,
  runningBoardOf,
  stepStartsOf,
  worktreeHolding,
  type RunningAgent,
  type RunningBoardInput,
  type RunningMemory,
  type RunningWait,
  withoutNames,
} from './running-board';

const NOW = 1_795_300_000_000;
const S = 1000;
const MIN = 60 * S;

function worktree(id: string, patch: Partial<WorktreeRow> = {}): WorktreeRow {
  return {
    id,
    path: `/repo/.claude/worktrees/${id}`,
    branch: `feat/${id}`,
    head: 'abc',
    mainCheckout: false,
    missing: false,
    standing: 'ahead',
    ahead: 1,
    lastCommitAt: (NOW - 30 * MIN) / 1000,
    lastCommitAuthor: null,
    lock: null,
    agentProcesses: [],
    ...patch,
  };
}

const claude = (pid: number, terminal: WorktreeRow['agentProcesses'][number]['terminal'] = null) => ({ pid, tool: 'claudeCode' as const, startedAt: (NOW - 60 * MIN) / 1000, standsHere: true, terminal });
/** An agent that stands elsewhere and ran a command here. */
const visiting = (pid: number) => ({ ...claude(pid), standsHere: false });

const left = (pid: number, patch: Partial<LeftAgent> = {}): LeftAgent => ({ pid, tool: 'claudeCode', startedAt: (NOW - 60 * MIN) / 1000, lastHereMs: NOW - 2 * S, program: 'ended', terminal: null, ...patch });

const line = (words: string, patch: Partial<StepLine> = {}): StepLine => ({ words: words.split(' '), full: words, description: null, scriptLines: null, kind: null, ...patch });

const step = (words: string, startedAtMs: number, endedAtMs: number | null = null, patch: Partial<AgentStep> = {}): AgentStep => ({
  tool: 'Bash',
  line: line(words),
  startedAtMs,
  endedAtMs,
  failed: false,
  ...patch,
});

function session(pid: number, worktreeId: string, recent: AgentStep[], patch: Partial<AgentSessionRow> = {}): AgentSessionRow {
  return { worktreeId, pid, state: 'working', name: `session ${pid}`, steps: { recent, background: [], question: null, contextTokens: null }, ...patch };
}

function subagent(number: number, recent: AgentStep[], patch: Partial<SubagentRun> = {}): SubagentRun {
  return { type: 'general', model: null, worktreeId: null, startedAtMs: NOW - 5 * MIN, lastRecordAtMs: recent.at(-1)?.endedAtMs ?? recent.at(-1)?.startedAtMs ?? null, toolUses: [], number, task: `task ${number}`, steps: { recent, background: [], question: null, contextTokens: null }, ...patch };
}

function input(patch: Partial<RunningBoardInput>): RunningBoardInput {
  return { nowMs: NOW, worktrees: [], sessions: [], activity: new Map(), pulse: null, waits: [], turns: [], commandReads: new Map(), seen: new Set(), ...patch };
}

const boardOf = (patch: Partial<RunningBoardInput>, memory: RunningMemory = EMPTY_RUNNING_MEMORY) => runningBoardOf(input(patch), memory);
const only = (patch: Partial<RunningBoardInput>, memory?: RunningMemory): RunningAgent => {
  const agents = boardAgents(boardOf(patch, memory).board);
  expect(agents).toHaveLength(1);
  return agents[0];
};

function activity(patch: Partial<WorktreeActivity> = {}): WorktreeActivity {
  return { stamp: 's', commits: [], onBase: false, uncommitted: 0, latestFile: null, files: [], removedFiles: [], readAtMs: 0, behind: 0, unpushed: 0, committedFiles: [], committedCount: 0, whole: true, ...patch };
}

const sessionLoad = (patch: Partial<SessionLoad>): SessionLoad => ({ memoryBytes: 1, cpuCores: 1, groups: [{ tool: 'agent', count: 1, memoryBytes: 1, cpuCores: 1 }], ...patch });
const loadRead = (sessions: Record<string, SessionLoad>): LoadRead => ({ status: 'read', sessions, mac: null, ports: null, outsidePrograms: null, weights: [] });

describe('the lead\u2019s line', () => {
  const tree = [worktree('a', { agentProcesses: [claude(10)] })];

  it('names the step now once a new command replaces the last', () => {
    const agent = only({ worktrees: tree, sessions: [session(10, 'a', [step('cargo test -p x', NOW - 20 * S, NOW - 3 * S), step('cat > pr.md', NOW - 2 * S)])] });
    expect(agent.line).toMatchObject({ kind: 'step', step: { step: { line: { full: 'cat > pr.md' } }, running: true } });
  });

  it('waits for its subagents while its own step only started them', () => {
    const runs = Array.from({ length: 5 }, (_, index) => subagent(index + 1, [step(`pnpm test ${index + 1}`, NOW - (index + 1) * 10 * S)]));
    const agent = only({ worktrees: tree, sessions: [session(10, 'a', [step('Agent', NOW - 4 * MIN, null, { tool: 'Agent' })], { subagents: { status: 'read', running: runs, unknown: 0 } })] });
    expect(agent.line).toMatchObject({ kind: 'waitsForSubagents', count: 5 });
    expect(agent.allSubagents.map(sub => sub.number)).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('tool uses per 20 s', () => {
  const tree = [worktree('a', { agentProcesses: [claude(10)] })];
  const atMs = NOW - NOW % (20 * S);
  const busy = session(10, 'a', [], {
    toolUses: [{ atMs: atMs - 20 * S, count: 2 }, { atMs, count: 1 }],
    subagents: { status: 'read', running: [subagent(1, [], { toolUses: [{ atMs, count: 4 }] }), subagent(2, [], { toolUses: [{ atMs: atMs - 40 * S, count: 3 }] })], unknown: 0 },
  });
  const counted = [{ atMs: atMs - 40 * S, count: 3 }, { atMs: atMs - 20 * S, count: 2 }, { atMs, count: 5 }];

  it('adds a session and its running subagents, each use once, with no step read', () => {
    expect(only({ worktrees: tree, sessions: [{ ...busy, steps: undefined }] }).toolUsesPer20s).toEqual(counted);
  });

  it('keeps them, and the pid in its key, for a session that ended with work left', () => {
    const { memory } = boardOf({ worktrees: tree, sessions: [busy] });
    const ended = only({ worktrees: [worktree('a', { leftAgents: [left(10)] })], activity: new Map([['a', activity({ uncommitted: 1, files: [{ path: 'a.ts', changedAt: null, isNew: false }] })]]) }, memory);
    expect(ended).toMatchObject({ state: 'endedWithWork', pid: null, toolUsesPer20s: counted });
    expect(pidOfAgentKey(ended.key)).toBe(10);
    expect(pidOfAgentKey('chat:10')).toBeNull();
  });

  it('keeps them where its session left the list a read before its program ended', () => {
    const listed = boardOf({ worktrees: tree, sessions: [busy] });
    const leaves = boardOf({ worktrees: tree, sessions: [] }, listed.memory);
    expect(boardAgents(leaves.board)).toMatchObject([{ toolUsesPer20s: counted }]);
    const work = new Map([['a', activity({ uncommitted: 1, files: [{ path: 'a.ts', changedAt: null, isNew: false }] })]]);
    expect(only({ worktrees: [worktree('a', { leftAgents: [left(10)] })], activity: work }, leaves.memory)).toMatchObject({ state: 'endedWithWork', toolUsesPer20s: counted });
  });
});

describe('activity', () => {
  const tree = [worktree('a', { agentProcesses: [{ ...claude(10), startedAt: (NOW - 3 * 60 * MIN) / 1000 }] })];
  const stalled = (age: number) => only({ worktrees: tree, sessions: [session(10, 'a', [step('sleep 900', NOW - age)])] });

  it('is active within 60 s of a sign, then no new sign, then quiet at 10 min', () => {
    expect(stalled(59 * S).activity).toBe('active');
    expect(stalled(60 * S).activity).toBe('noSign');
    expect(stalled(10 * MIN - 1).activity).toBe('noSign');
    const quiet = stalled(10 * MIN);
    expect(quiet.activity).toBe('quiet');
    expect(quiet.group).toBe('trouble');
    expect(quiet.line).toMatchObject({ kind: 'quiet', sinceMs: NOW - 10 * MIN });
  });

  it('is never quiet on its long life alone while its steps are not read', () => {
    const read = session(10, 'a', []);
    expect(only({ worktrees: tree, sessions: [read] }).state).toBe('quiet');
    expect(only({ worktrees: tree, sessions: [{ ...read, steps: undefined }] })).toMatchObject({ state: 'working', line: { kind: 'programs' } });
    expect(only({ worktrees: tree, sessions: [] }).state).toBe('working');
  });

  it('says no CPU beside a running step with no new sign', () => {
    expect(stalled(3 * MIN).line).toMatchObject({ kind: 'step', noCpuSinceMs: NOW - 3 * MIN });
  });

  it('counts the step programs\u2019 CPU as a sign, never the agent program\u2019s own', () => {
    const sessions = [session(10, 'a', [step('cargo build', NOW - 25 * MIN)])];
    const busy = rememberLoad(EMPTY_RUNNING_MEMORY, { read: loadRead({ '10': sessionLoad({ cpuCores: 4, stepCpuCores: 0.2, groups: [{ tool: 'rust', count: 2, memoryBytes: 1, cpuCores: 0.2 }] }) }), pids: [10], atMs: NOW - 5 * S });
    const kept = only({ worktrees: tree, sessions }, busy);
    expect(kept.activity).toBe('active');
    expect(kept.group).toBe('working');

    const spinning = rememberLoad(EMPTY_RUNNING_MEMORY, { read: loadRead({ '10': sessionLoad({ cpuCores: 8, stepCpuCores: 0 }) }), pids: [10], atMs: NOW - 5 * S });
    expect(only({ worktrees: tree, sessions }, spinning).activity).toBe('quiet');
  });

  it('is compiling while the Rust compiler works in a build or test, by whichever word the command has', () => {
    const busy = rememberLoad(EMPTY_RUNNING_MEMORY, { read: loadRead({ '10': sessionLoad({ stepCpuCores: 3, groups: [{ tool: 'rust', count: 2, memoryBytes: 1, cpuCores: 3 }] }) }), pids: [10], atMs: NOW - 5 * S });
    const kindOf = (kind: StepLine['kind']) => {
      const agent = only({ worktrees: tree, sessions: [session(10, 'a', [step('cargo test', NOW - MIN, null, { line: line('cargo test', { kind }) })])] }, busy);
      return agent.line?.kind === 'step' ? agent.line.step.kind : null;
    };
    expect((['build', 'test', 'rustBuild', 'rustTest', 'typecheck'] as const).map(kindOf)).toEqual(['compiling', 'compiling', 'compiling', 'compiling', 'typecheck']);
  });

  it('is quiet once a running command\u2019s programs have been gone for 2 min', () => {
    const sessions = [session(10, 'a', [step('cargo test', NOW - 25 * MIN)])];
    const child = sessionLoad({ stepCpuCores: 0, groups: [{ tool: 'other', count: 1, memoryBytes: 1, cpuCores: 0 }] });
    let memory = rememberLoad(EMPTY_RUNNING_MEMORY, { read: loadRead({ '10': sessionLoad({ stepCpuCores: 0.3, groups: child.groups }) }), pids: [10], atMs: NOW - 3 * MIN });
    memory = rememberLoad(memory, { read: loadRead({ '10': child }), pids: [10], atMs: NOW - 2 * MIN - 6 * S });
    // Asleep: its program is still there, so it reads no CPU, not quiet.
    expect(only({ worktrees: tree, sessions }, memory).activity).toBe('noSign');
    // Killed just after that sample: the next one, 5 s later, finds it gone.
    memory = rememberLoad(memory, { read: loadRead({ '10': sessionLoad({ stepCpuCores: 0 }) }), pids: [10], atMs: NOW - 2 * MIN - S });
    memory = rememberLoad(memory, { read: loadRead({ '10': sessionLoad({ stepCpuCores: 0 }) }), pids: [10], atMs: NOW - S });
    expect(only({ worktrees: tree, sessions, nowMs: NOW - 2 * S }, memory).activity).toBe('noSign');
    // Quiet 2 min after the first sample that missed it: 2 min 5 s after the kill.
    expect(only({ worktrees: tree, sessions, nowMs: NOW - S }, memory).activity).toBe('quiet');
  });

  it('never calls a subagent quiet on its records alone while its lead\u2019s programs are busy', () => {
    const memory = rememberLoad(EMPTY_RUNNING_MEMORY, { read: loadRead({ '10': sessionLoad({ stepCpuCores: 1 }) }), pids: [10], atMs: NOW - 5 * S });
    const runs = [subagent(1, [step('pnpm test', NOW - 20 * MIN)])];
    const agent = only({ worktrees: tree, sessions: [session(10, 'a', [step('Agent', NOW - 30 * MIN, null, { tool: 'Agent' })], { subagents: { status: 'read', running: runs, unknown: 0 } })] }, memory);
    expect(agent.allSubagents[0]).toMatchObject({ activity: 'noSign', state: 'working' });
  });

  it('gives a stand-in that spins, writes no record and holds an older dev server no sign, and quiet at 10 min', () => {
    const devServer = sessionLoad({ cpuCores: 8, stepCpuCores: 0, groups: [{ tool: 'agent', count: 1, memoryBytes: 1, cpuCores: 7 }, { tool: 'node', count: 1, memoryBytes: 1, cpuCores: 1 }] });
    const lastRecord = NOW - 10 * MIN;
    let memory = EMPTY_RUNNING_MEMORY;
    for (let at = lastRecord; at <= NOW; at += 5 * S) memory = rememberLoad(memory, { read: loadRead({ '10': devServer }), pids: [10], atMs: at });
    const sessions = [session(10, 'a', [step('sleep 3600', lastRecord)])];
    expect(only({ worktrees: tree, sessions, nowMs: NOW - 1 }, memory)).toMatchObject({ activity: 'noSign', group: 'working', lastSignAtMs: lastRecord });
    expect(only({ worktrees: tree, sessions }, memory)).toMatchObject({ activity: 'quiet', group: 'trouble' });
  });
});

describe('groups', () => {
  it('orders Needs you, Failed or quiet, Working, Finished, Idle, and keeps arrival order inside one', () => {
    const ids = ['w1', 'w2', 'w3', 'w4', 'w5', 'w6'];
    const worktrees = ids.map((id, index) => worktree(id, { agentProcesses: [claude(index + 1)] }));
    const at = (pid: number, state: AgentSessionRow['state'], recent: AgentStep[]) => session(pid, `w${pid}`, recent, { state });
    const sessions = [
      at(1, 'replied', [step('git commit', NOW - 2 * MIN, NOW - MIN)]),
      at(2, 'working', [step('pnpm test', NOW - 10 * S)]),
      at(3, 'failed', [step('pnpm build', NOW - MIN, NOW - 30 * S, { failed: true })]),
      at(4, 'waitingApproval', [step('rm -rf out', NOW - 20 * S)]),
      at(5, 'replied', [step('git push', NOW - 3 * MIN, NOW - 2 * MIN)]),
      at(6, 'working', [step('cargo test', NOW - 5 * S)]),
    ];
    const seen = new Set([`agent:5@${NOW - 2 * MIN}`]);
    const { board, memory } = boardOf({ worktrees, sessions, seen });
    expect(board.groups.map(group => group.key)).toEqual(RUNNING_GROUP_ORDER);
    expect(board.groups.map(group => group.agents.map(agent => agent.pid))).toEqual([[4], [3], [2, 6], [1], [5]]);

    // A row keeps its place in its group when the others change.
    const later = runningBoardOf(input({ worktrees, sessions: sessions.map(row => (row.pid === 2 ? { ...row, steps: { ...row.steps!, recent: [step('pnpm lint', NOW - S)] } } : row)), seen }), memory);
    expect(later.board.groups.find(group => group.key === 'working')?.agents.map(agent => agent.pid)).toEqual([2, 6]);
  });

  it('draws no empty group', () => {
    const { board } = boardOf({ worktrees: [worktree('a', { agentProcesses: [claude(1)] })], sessions: [session(1, 'a', [step('pnpm test', NOW - S)])] });
    expect(board.groups.map(group => group.key)).toEqual(['working']);
  });

  it('finishes when it answered, not when its last command ended', () => {
    const old = [step('git push', NOW - 4 * MIN, NOW - 3 * MIN)];
    const answered = (recent: AgentStep[], answeredAtMs: number, state: AgentSessionRow['state'] = 'replied') => ({
      worktrees: [worktree('a', { agentProcesses: [claude(1)] })],
      sessions: [session(1, 'a', recent, { state, steps: { recent, background: [], question: null, contextTokens: null, answeredAtMs } })],
    });
    const before = only(answered(old, NOW - 2 * MIN));
    expect(before.line).toMatchObject({ kind: 'finished', endedAtMs: NOW - 2 * MIN });
    const seen = new Set([before.seenKey!]);
    expect(only({ ...answered(old, NOW - 2 * MIN), seen }).state).toBe('idle');
    const later = only({ ...answered(old, NOW - 5 * S), seen });
    expect([later.state, later.line]).toEqual(['finished', { kind: 'finished', endedAtMs: NOW - 5 * S, files: null, sinceMs: null }]);
    const first = only({ ...answered([], NOW - 5 * S), seen: new Set(['agent:1@unknown']) });
    expect([first.state, first.line]).toMatchObject(['finished', { endedAtMs: NOW - 5 * S }]);
  });

  it('names no command of before its last answer while it works on the next one', () => {
    const recent = [step('git push', NOW - 40 * S, NOW - 30 * S, { failed: true })];
    const agent = only({
      worktrees: [worktree('a', { agentProcesses: [claude(1)] })],
      sessions: [session(1, 'a', recent, { steps: { recent, background: [], question: null, contextTokens: null, answeredAtMs: NOW - 20 * S } })],
    });
    expect([agent.state, agent.line, newestStepOf(agent)]).toEqual(['working', { kind: 'noStep', sinceMs: NOW - 20 * S }, null]);
  });

  it('moves a finished agent to Idle once seen, and shows a later finish again', () => {
    const tree = [worktree('a', { agentProcesses: [claude(1)] })];
    const finished = only({ worktrees: tree, sessions: [session(1, 'a', [step('git push', NOW - MIN, NOW - 30 * S)], { state: 'replied' })] });
    expect(finished.group).toBe('finished');
    const seen = new Set([finished.seenKey!]);
    expect(only({ worktrees: tree, seen, sessions: [session(1, 'a', [step('git push', NOW - MIN, NOW - 30 * S)], { state: 'replied' })] }).group).toBe('idle');
    expect(only({ worktrees: tree, seen, sessions: [session(1, 'a', [step('git push', NOW - 20 * S, NOW - 10 * S)], { state: 'replied' })] }).group).toBe('finished');
  });

});

it('knows an agent of Atlas\u2019s own terminals while only its session is listed, and once it left', () => {
  const { board, memory } = boardOf({ worktrees: [worktree('a', { agentProcesses: [claude(1, 'atlas')] })], sessions: [session(1, 'a', [])] });
  expect(boardAgents(board)).toMatchObject([{ terminal: 'atlas' }]);
  expect(only({ worktrees: [worktree('a')], sessions: [session(1, 'a', [])] }, memory).terminal).toBe('atlas');
  const uncommitted = new Map([['a', activity({ uncommitted: 1 })]]);
  expect(only({ worktrees: [worktree('a', { leftAgents: [left(1, { terminal: 'atlas' })] })], activity: uncommitted }).terminal).toBe('atlas');
});

describe('an agent that left', () => {
  const working = [worktree('a', { agentProcesses: [claude(1)] })];
  const gone = (patch: Partial<LeftAgent> = {}) => [worktree('a', { leftAgents: [left(1, patch)] })];
  const files = (uncommitted: number | null = 3) => new Map([['a', activity({ uncommitted, files: [{ path: 'a.ts', changedAt: null, isNew: false }] })]]);

  it('is shown with the files it left and when it was last here, though no page looked, until it is seen', () => {
    const first = boardOf({ worktrees: gone(), activity: files() });
    const agent = boardAgents(first.board)[0];
    expect(agent).toMatchObject({ state: 'endedWithWork', group: 'trouble', line: { kind: 'ended', endedAtMs: NOW - 2 * S } });
    expect(first.board.counts.agents).toBe(0);
    const seen = { worktrees: gone(), activity: files(), seen: new Set([agent.seenKey!]) };
    expect(boardAgents(boardOf(seen, first.memory).board)).toEqual([]);
    expect(only({ ...seen, worktrees: gone({ program: 'running' }) }).state).toBe('quiet');
  });

  it('is quiet, never ended, while its program runs on', () => {
    const agent = only({ worktrees: gone({ program: 'running', lastHereMs: NOW - 2 * MIN }), activity: files() });
    expect(agent).toMatchObject({ state: 'quiet', group: 'trouble', lastSignAtMs: NOW - 2 * MIN, line: { kind: 'quiet', last: null, sinceMs: NOW - 2 * MIN } });
  });

  it('goes with no files left, and waits for Git\u2019s answer unless the page saw it at work', () => {
    expect(boardAgents(boardOf({ worktrees: gone(), activity: files(0) }).board)).toEqual([]);
    expect(boardAgents(boardOf({ worktrees: gone() }).board)).toEqual([]);
    const { memory } = boardOf({ worktrees: working });
    const unread = boardOf({ worktrees: gone() }, memory);
    expect(boardAgents(unread.board)).toMatchObject([{ state: 'endedWithWork', line: { files: null } }]);
    expect(only({ worktrees: gone(), activity: files() }, unread.memory).line).toMatchObject({ files: { total: 3 } });
  });

  it('stands at its home, not where a command of it ran last, and is gone with that one clean', () => {
    const trees = [worktree('b', { leftAgents: [left(1)] }), ...gone()];
    const both = new Map([...files(), ['b', activity({ uncommitted: 9 })] as const]);
    const { memory } = boardOf({ worktrees: [worktree('b', { agentProcesses: [claude(1)] }), ...working], sessions: [session(1, 'a', [])] });
    expect(only({ worktrees: trees, activity: both }, memory).worktreeId).toBe('a');
    let clean = memory;
    for (let read = 0; read < 2; read++) {
      const next = boardOf({ worktrees: trees, activity: new Map([...both, ...files(0)]) }, clean);
      expect(boardAgents(next.board)).toEqual([]);
      clean = next.memory;
    }
  });

  it('is told of by no row while a program of its pid works', () => {
    expect(only({ worktrees: [worktree('a', { agentProcesses: [claude(1)], leftAgents: [left(1, { startedAt: 1 })] })], activity: files() }).state).toBe('working');
  });

  it('keeps its name when the list of programs lets go of it before the list of sessions does', () => {
    const named = [session(1, 'a', [], { name: 'NAMED' })];
    const atWork = boardOf({ worktrees: working, activity: files(), sessions: named });
    const between = boardOf({ worktrees: [worktree('a')], activity: files(), sessions: named }, atWork.memory);
    expect(only({ worktrees: gone(), activity: files() }, between.memory).name).toBe('NAMED');
    const another = gone({ startedAt: 1 });
    expect(only({ worktrees: another, activity: files() }, between.memory).name).toBeNull();
  });

  it('keeps no name once names go off', () => {
    const named = boardOf({ worktrees: working, activity: files(), sessions: [session(1, 'a', [], { name: 'NAMED' })] });
    const unlisted = boardOf({ worktrees: working, activity: files() }, named.memory);
    const ended = boardOf({ worktrees: gone(), activity: files() }, unlisted.memory);
    expect(boardAgents(ended.board)[0].name).toBe('NAMED');
    expect(only({ worktrees: gone({ startedAt: 1 }), activity: files() }, unlisted.memory).name).toBeNull();
    for (const { memory } of [named, ended]) expect(only({ worktrees: gone(), activity: files() }, withoutNames(memory))).toMatchObject({ name: null, state: 'endedWithWork' });
  });
});

describe('with reads missing at random', () => {
  const WORDS = ['working', 'waitingApproval', 'waitingAnswer', 'replied', 'failed', null] as const;
  /** Deterministic, so a failing script is named by its number. */
  const randomOf = (seed: number) => {
    let at = seed + 1;
    return (below: number) => {
      at = (at * 48271) % 2147483647;
      return Math.floor((at / 2147483647) * below);
    };
  };

  it('ends no agent that runs, loses no wait and forgets nobody who ended with files left', () => {
    const drawn = { waits: 0, ended: 0, quiet: 0 };
    for (let script = 0; script < 150; script++) {
      const random = randomOf(script);
      const agents = Array.from({ length: 4 }, (_, index) => ({ pid: index + 1, id: `w${index + 1}`, program: 'running' as LeftAgent['program'], here: true, lastHereMs: NOW, word: WORDS[0] as (typeof WORDS)[number], atMs: NOW }));
      let memory = EMPTY_RUNNING_MEMORY;
      for (let read = 0; read < 25; read++) {
        const nowMs = NOW + (read + 1) * 30 * S;
        for (const agent of agents) {
          if (agent.program === 'ended') continue;
          if (random(25) === 0) Object.assign(agent, { program: 'ended', here: false });
          else if (random(10) === 0) agent.here = !agent.here;
          if (agent.here) agent.lastHereMs = nowMs;
          if (random(4) === 0) Object.assign(agent, { word: WORDS[random(WORDS.length)], atMs: nowMs });
        }
        const isMissing = () => random(5) === 0;
        const [stepsMissing, gitMissing, pulseMissing] = [isMissing(), isMissing(), isMissing()];
        if (isMissing()) memory = EMPTY_RUNNING_MEMORY;
        const answer = runningBoardOf(input({
          nowMs,
          worktrees: agents.map(({ pid, id, here, program, lastHereMs }) => worktree(id, here ? { agentProcesses: [claude(pid)] } : { leftAgents: [left(pid, { program, lastHereMs })] })),
          sessions: agents.filter(agent => agent.here).map(({ pid, id, word, atMs }) => session(pid, id, [step('ls', atMs, atMs)], { state: word, ...(stepsMissing && { steps: undefined }) })),
          activity: new Map(gitMissing ? [] : agents.map(({ id }) => [id, activity({ uncommitted: 1 })])),
          pulse: pulseMissing ? null : {},
        }), memory);
        ({ memory } = answer);
        const stateOf = new Map(boardAgents(answer.board).map(({ key, state }) => [key, state]));
        for (const { pid, program, here, word } of agents) {
          const state = stateOf.get(`agent:${pid}`);
          const about = `script ${script}, read ${read}, agent ${pid}`;
          expect(state === 'endedWithWork' && program === 'running', about).toBe(false);
          if (here && (word === 'waitingApproval' || word === 'waitingAnswer')) {
            expect(state, about).toBe(word);
            drawn.waits += 1;
          } else if (here) {
            expect(state === 'waitingApproval' || state === 'waitingAnswer' || state === undefined, about).toBe(false);
          } else if (!gitMissing) {
            expect(state, about).toBe(program === 'ended' ? 'endedWithWork' : 'quiet');
            drawn[program === 'ended' ? 'ended' : 'quiet'] += 1;
          }
        }
      }
    }
    expect(Math.min(...Object.values(drawn))).toBeGreaterThan(100);
  });
});

describe('a session with 18 subagents', () => {
  const lead = step('Agent', NOW - 8 * MIN, null, { tool: 'Agent' });
  const runs = Array.from({ length: 18 }, (_, index) => {
    const number = index + 1;
    // The request stops the subagent that asked last: its open step is the newest.
    if (number === 7) return subagent(number, [step('git push', NOW - 2 * S)]);
    if (number === 12) return subagent(number, [step('pnpm test', NOW - 14 * MIN, NOW - 12 * MIN)], { startedAtMs: NOW - 15 * MIN, lastRecordAtMs: NOW - 12 * MIN });
    return subagent(number, [step(`cargo test -p crate${number}`, NOW - 10 * S - number * 5 * S)]);
  });
  const tree = [worktree('a', { agentProcesses: [claude(10, 'ghostty')] })];
  const agent = only({ worktrees: tree, sessions: [session(10, 'a', [lead], { state: 'waitingApproval', subagents: { status: 'read', running: runs, unknown: 0 } })] });

  it('lifts the waiting and the quiet one, and puts the lead in Needs you', () => {
    expect(agent.group).toBe('needsYou');
    expect(agent.liftedBy).toMatchObject({ number: 7, state: 'waiting' });
    expect(agent.allSubagents.filter(sub => sub.lifted).map(sub => [sub.number, sub.state])).toEqual([
      [7, 'waiting'],
      [12, 'quiet'],
    ]);
  });

  it('asks where to answer, with the waiting subagent\u2019s command and no answer', () => {
    expect(agent.ask).toMatchObject({ kind: 'outside', tool: 'claudeCode', terminal: 'ghostty', folder: '/repo/.claude/worktrees/a', step: { step: { line: { full: 'git push' } } } });
    expect(agent.ask).not.toHaveProperty('choices');
  });

  it('counts every subagent', () => {
    const { board } = boardOf({ worktrees: tree, sessions: [session(10, 'a', [lead], { subagents: { status: 'read', running: runs, unknown: 0 } })] });
    expect(board.counts).toMatchObject({ agents: 1, subagents: 18 });
  });

  it('keeps the lead at work while another of its subagents runs a step, and names the quiet one on its own line', () => {
    const working = only({ worktrees: tree, sessions: [session(10, 'a', [lead], { subagents: { status: 'read', running: runs.filter(run => run.number !== 7), unknown: 0 } })] });
    expect(working).toMatchObject({ group: 'working', state: 'working' });
    expect(working.allSubagents.find(run => run.number === 12)).toMatchObject({ state: 'quiet' });
  });
});

describe('failed and quiet, judged on the newest step of the session and its subagents', () => {
  const tree = [worktree('a', { agentProcesses: [claude(10)] })];
  const lead = step('Agent', NOW - 30 * MIN, null, { tool: 'Agent' });
  const failedStep = (endedAgo: number) => step('pnpm test', NOW - endedAgo - 5 * S, NOW - endedAgo, { failed: true });
  const agentOf = (recent: AgentStep[], running: SubagentRun[] = [], patch: Partial<AgentSessionRow> = {}) =>
    only({ worktrees: tree, sessions: [session(10, 'a', recent, { subagents: { status: 'read', running, unknown: 0 }, ...patch })] });

  it('is failed once a failed step has been the newest for 60 s, not before', () => {
    expect(agentOf([failedStep(59 * S)]).state).toBe('working');
    expect(agentOf([failedStep(60 * S)])).toMatchObject({ state: 'failed', group: 'trouble' });
  });

  it('is not failed when a step followed, in the session or in a subagent', () => {
    expect(agentOf([failedStep(3 * MIN), step('git status', NOW - 2 * MIN, NOW - 2 * MIN + S)]).state).toBe('working');
    expect(agentOf([failedStep(3 * MIN)], [subagent(1, [step('ls', NOW - 2 * MIN, NOW - 2 * MIN + S)])]).state).toBe('working');
  });

  it('is failed when the newest step is a subagent\u2019s and failed', () => {
    expect(agentOf([lead], [subagent(1, [failedStep(2 * MIN)])]).state).toBe('failed');
  });

  it('is neither failed nor quiet while a step runs in either', () => {
    expect(agentOf([failedStep(2 * MIN)], [subagent(1, [step('pnpm build', NOW - 5 * MIN)])]).state).toBe('working');
    expect(agentOf([step('pnpm build', NOW - 5 * MIN)], [subagent(1, [failedStep(2 * MIN)])]).state).toBe('working');
    expect(agentOf([lead], [subagent(1, [step('ls', NOW - 20 * MIN, NOW - 19 * MIN)]), subagent(2, [step('pnpm build', NOW - 5 * MIN)])]).state).toBe('working');
  });

  it('is quiet when no step runs and nothing has moved for ten minutes, and when a step left open gave no sign for as long', () => {
    expect(agentOf([step('ls', NOW - 12 * MIN, NOW - 11 * MIN)]).state).toBe('quiet');
    expect(agentOf([lead], [subagent(1, [step('sleep 900', NOW - 11 * MIN)], { startedAtMs: NOW - 12 * MIN })]).state).toBe('quiet');
  });

  it('is finished, not failed, when the turn ended after a failed step, and at work while a subagent goes on', () => {
    expect(agentOf([failedStep(2 * MIN)], [], { state: 'replied' }).state).toBe('finished');
    expect(agentOf([failedStep(2 * MIN)], [subagent(1, [step('pnpm build', NOW - 30 * S)])], { state: 'replied' }).state).toBe('working');
  });
});

describe('newestStepOf', () => {
  it('names the step running last, the lead\u2019s own first, and skips the step that only starts subagents', () => {
    const tree = [worktree('a', { agentProcesses: [claude(10)] })];
    const lead = step('Agent', NOW - 4 * MIN, null, { tool: 'Agent' });
    const withRuns = (recent: AgentStep[], running: SubagentRun[]) => only({ worktrees: tree, sessions: [session(10, 'a', recent, { subagents: { status: 'read', running, unknown: 0 } })] });
    expect(newestStepOf(withRuns([lead], [subagent(1, [step('pnpm test', NOW - 60 * S)]), subagent(2, [step('ls', NOW - 9 * S, NOW - 8 * S)])]))?.step.line.full).toBe('pnpm test');
    expect(newestStepOf(withRuns([step('pnpm build', NOW - 2 * MIN)], [subagent(1, [step('pnpm test', NOW - 60 * S)])]))?.step.line.full).toBe('pnpm build');
    expect(newestStepOf(withRuns([step('git diff', NOW - 40 * S, NOW - 39 * S)], [subagent(1, [step('ls', NOW - 9 * S, NOW - 8 * S)])]))?.step.line.full).toBe('ls');
    expect(newestStepOf(withRuns([], []))).toBeNull();
  });
});

describe('asks', () => {
  const push: CommandLineRead = { line: line('git push -u origin x'), push: { remote: 'origin', refspecs: ['x'] }, whole: true };
  const tree = [worktree('main', { path: '/repo', branch: 'main', mainCheckout: true, standing: 'base' }), worktree('x', { branch: 'x' })];
  const wait = (patch: Partial<RunningWait> = {}): RunningWait => ({
    key: 'session-1:request-1',
    agent: 'Claude Code',
    since: NOW - 40 * S,
    opensHere: true,
    folderRoot: '/repo',
    answer: { kind: 'command', command: 'git push -u origin x', cwd: '/repo/.claude/worktrees/x/src' },
    ...patch,
  });
  const files = new Map([['x', activity({ unpushed: 2, uncommitted: 3 })]]);

  it('matches a wait to the worktree that is the deepest prefix of its folder', () => {
    expect(worktreeHolding(tree, '/repo/.claude/worktrees/x/src')?.id).toBe('x');
    expect(worktreeHolding(tree, '/repo/src')?.id).toBe('main');
    expect(worktreeHolding(tree, '/repository')).toBeNull();
  });

  it('lists the turn of the agent inside the app as at work, however long it says nothing, and its card as the same agent', () => {
    const turn = { conversation: 'built-in:c1', agent: 'llama3.2', folder: '/repo/docs', startedAtMs: NOW - 40 * MIN };
    const pulse = { main: { lastChangeAtMs: NOW - 30 * MIN } } as unknown as RunningBoardInput['pulse'];
    const running = only({ worktrees: [tree[0]!], turns: [turn], pulse });
    expect(running).toMatchObject({ key: 'chat:built-in:c1', group: 'working', state: 'working', name: 'llama3.2', branch: 'main', line: { kind: 'turn', sinceMs: turn.startedAtMs }, ask: null });
    const asks = only({ worktrees: [tree[0]!], waits: [wait({ key: 'built-in:c1:approval-1', agent: 'llama3.2', answer: null })] });
    expect(asks).toMatchObject({ key: running.key, group: 'needsYou' });
    expect(boardOf({ worktrees: [tree[0]!], turns: [{ ...turn, folder: '/elsewhere' }] }).board.groups).toEqual([]);
  });

  it('asks the push question with what a yes leaves behind, and offers only Allow once and Deny', () => {
    const agent = only({ worktrees: tree, waits: [wait()], commandReads: new Map([['git push -u origin x', push]]), activity: files });
    expect(agent).toMatchObject({ key: 'chat:session-1', group: 'needsYou', state: 'asks' });
    expect(agent.ask).toMatchObject({ kind: 'atlas', waitKey: 'session-1:request-1', question: { kind: 'push', count: 2, remote: 'origin' }, notCommitted: 3 });
    expect(agent.ask?.kind === 'atlas' && agent.ask.choices).toEqual(['allow_once', 'reject_once']);
  });

  it('uses the card\u2019s own title, with no consequence, for any other command', () => {
    const reads = new Map([['git push origin main:release', { line: line('git push origin main:release'), push: { remote: 'origin', refspecs: ['main:release'] }, whole: true }]]);
    const agent = only({ worktrees: tree, waits: [wait({ answer: { kind: 'command', command: 'git push origin main:release', cwd: null }, folderRoot: '/repo/.claude/worktrees/x' })], commandReads: reads, activity: files });
    expect(agent.ask).toMatchObject({ question: { kind: 'command' }, notCommitted: null, choices: ['allow_once', 'reject_once'] });
  });

  it('allows here only a command its row shows whole, and sends the rest to be answered there', () => {
    const chained = 'git status && git push --force origin HEAD:main';
    const cut: CommandLineRead = { line: line('git status'), push: null, whole: false };
    const cutAgent = only({ worktrees: tree, waits: [wait({ answer: { kind: 'command', command: chained, cwd: null }, folderRoot: '/repo/.claude/worktrees/x' })], commandReads: new Map([[chained, cut]]), activity: files });
    expect(cutAgent.ask).toMatchObject({ choices: [] });
    const unread = only({ worktrees: tree, waits: [wait()], activity: files });
    expect(unread.ask).toMatchObject({ choices: [], line: null });
    const whole = only({ worktrees: tree, waits: [wait()], commandReads: new Map([['git push -u origin x', push]]), activity: files });
    expect(whole.ask).toMatchObject({ choices: ['allow_once', 'reject_once'] });
  });

  it('asks a push only with an explicit remote and the worktree\u2019s own commits', () => {
    const read = (remote: string, refspecs: string[]): CommandLineRead => ({ line: line('git push'), push: { remote, refspecs }, whole: true });
    expect(plainPushRemote(read('origin', []), 'x')).toBe('origin');
    expect(plainPushRemote(read('origin', ['HEAD']), 'x')).toBe('origin');
    expect(plainPushRemote(read('origin', ['x']), 'x')).toBe('origin');
    expect(plainPushRemote(read('origin', ['y']), 'x')).toBeNull();
    expect(plainPushRemote(read('', []), 'x')).toBeNull();
    expect(plainPushRemote({ line: line('git status'), push: null, whole: true }, 'x')).toBeNull();
  });

  it('opens a write there with no answer', () => {
    const agent = only({ worktrees: tree, waits: [wait({ answer: { kind: 'openThere' }, ask: { action: 'edit', target: 'notes.md' }, folderRoot: '/repo/.claude/worktrees/x' })] });
    expect(agent.ask).toMatchObject({ question: { kind: 'card', action: 'edit', target: 'notes.md' }, choices: [] });
  });

  it('names the folder of a request, and whether its own conversation opens from here', () => {
    const asked = (opensHere: boolean) => only({ worktrees: tree, waits: [wait({ opensHere, folderRoot: '/repo/.claude/worktrees/x' })] }).ask;
    expect(asked(false)).toMatchObject({ openThere: false, folder: '/repo/.claude/worktrees/x' });
    expect(asked(true)).toMatchObject({ openThere: true });
  });

  it('keeps a request on a card of its own beside a program of the same worktree', () => {
    const beside = [tree[0]!, worktree('x', { branch: 'x', agentProcesses: [claude(50)] })];
    const agents = boardAgents(boardOf({ worktrees: beside, waits: [wait()], activity: files }).board);
    expect(agents.map(agent => agent.key).sort()).toEqual(['agent:50', 'chat:session-1']);
    expect(agents.find(agent => agent.key === 'agent:50')?.ask).toBeNull();
  });

  it('shows one request a conversation at a time, the oldest', () => {
    const agent = only({ worktrees: tree, waits: [wait({ key: 'session-1:b', since: NOW - 5 * S }), wait({ key: 'session-1:a', since: NOW - 50 * S })] });
    expect(agent.ask).toMatchObject({ waitKey: 'session-1:a' });
  });

  it('asks the same push question of an agent started outside Atlas, and reads its waiting command', () => {
    const waiting = session(10, 'x', [step('git push -u origin x', NOW - 30 * S)], { state: 'waitingApproval' });
    const outsideTree = [tree[0], worktree('x', { branch: 'x', agentProcesses: [claude(10, 'iterm')] })];
    expect(commandsToRead([wait()], [waiting, session(11, 'x', [step('pnpm test', NOW - S)])])).toEqual(['git push -u origin x']);
    const agent = only({ worktrees: outsideTree, sessions: [waiting], commandReads: new Map([['git push -u origin x', push]]), activity: files });
    expect(agent.ask).toMatchObject({ kind: 'outside', push: { count: 2, remote: 'origin' }, terminal: 'iterm' });
    const unread = only({ worktrees: outsideTree, sessions: [waiting], activity: files });
    expect(unread.ask).toMatchObject({ kind: 'outside', push: null });
  });

  it('ignores a wait in a folder outside the repository', () => {
    const { board } = boardOf({ worktrees: [worktree('x', { branch: 'x' })], waits: [wait({ folderRoot: '/elsewhere', answer: { kind: 'outsideAccess', path: '/etc/hosts' } })] });
    expect(board.counts.agents).toBe(0);
  });

  it('tells an outside agent waiting where to answer, with no choice', () => {
    const agent = only({ worktrees: [worktree('a', { agentProcesses: [claude(10, 'iterm')] })], sessions: [session(10, 'a', [step('AskUserQuestion', NOW - 20 * S, null, { tool: 'AskUserQuestion' })], { state: 'waitingAnswer', steps: { recent: [], background: [], question: 'Which branch?', contextTokens: null } })] });
    expect(agent.ask).toEqual({ kind: 'outside', tool: 'claudeCode', waitsFor: 'answer', terminal: 'iterm', folder: '/repo/.claude/worktrees/a', question: 'Which branch?', push: null, step: null, sinceMs: null });
  });
});

describe('an agent that ran a command in a folder it does not stand in', () => {
  it('stands in its own folder, also when the list was not read, and is a visitor where it has none here', () => {
    const both = [worktree('task', { agentProcesses: [visiting(10)] }), worktree('home', { agentProcesses: [claude(10)] })];
    expect(only({ worktrees: both })).toMatchObject({ worktreeId: 'home', isVisitor: false, worktreeIds: ['task', 'home'] });
    expect(only({ worktrees: both.toReversed() })).toMatchObject({ worktreeId: 'home', isVisitor: false });
    expect(only({ worktrees: [both[0]!] })).toMatchObject({ worktreeId: 'task', isVisitor: true });
  });

  it('is no visitor where its own list names it, wherever its commands run', () => {
    const trees = [worktree('task', { agentProcesses: [visiting(10)] }), worktree('home')];
    expect(only({ worktrees: trees, sessions: [session(10, 'home', [])] })).toMatchObject({ worktreeId: 'home', isVisitor: false });
    expect(only({ worktrees: trees, sessions: [session(10, 'task', [])] })).toMatchObject({ worktreeId: 'task', isVisitor: false });
  });
});

describe('counts and folders', () => {
  it('counts every worktree Git lists, the main checkout included', () => {
    const worktrees = [worktree('main', { mainCheckout: true }), ...Array.from({ length: 39 }, (_, index) => worktree(`w${index}`))];
    expect(boardOf({ worktrees }).board.counts).toEqual({ agents: 0, subagents: 0, worktrees: 40 });
  });

  it('credits files in a folder two agents share to neither', () => {
    const worktrees = [worktree('a', { agentProcesses: [claude(1), { ...claude(2), tool: 'codex' as const }] })];
    const files = new Map([['a', activity({ uncommitted: 1, files: [{ path: 'shared.ts', changedAt: null, isNew: false }] })]]);
    const agents = boardAgents(boardOf({ worktrees, activity: files, sessions: [session(1, 'a', [step('git commit', NOW - MIN, NOW - 50 * S)], { state: 'replied' })] }).board);
    const finished = agents.find(agent => agent.pid === 1)!;
    expect(finished.sharesWith).toEqual(['agent:2']);
    expect(finished.line).toMatchObject({ kind: 'finished', files: null });
  });

  it('gives the load read the start of each session\u2019s running step', () => {
    expect(stepStartsOf([session(1, 'a', [step('pnpm test', NOW - 9 * S)]), session(2, 'a', [step('ls', NOW - 9 * S, NOW - 8 * S)])])).toEqual({ 1: NOW - 9 * S });
  });
});

describe('a session that is closed at rest', () => {
  const home = worktree('main', { agentProcesses: [claude(1)] });
  const rests = session(1, 'main', [step('ls', NOW - 20 * S, NOW - 19 * S)], { state: 'replied' });

  it('stays finished while its program still ends, and is said to run where the program goes on', () => {
    const before = boardOf({ worktrees: [home], sessions: [rests] });
    const [finished] = boardAgents(before.board);
    expect(finished!.state).toBe('finished');
    const after = boardOf({ worktrees: [home], sessions: [], nowMs: NOW + 2 * S }, before.memory);
    expect(boardAgents(after.board)[0]).toMatchObject({ isListed: false, state: 'finished', group: 'finished', line: finished!.line, seenKey: finished!.seenKey });
    expect(boardAgents(boardOf({ worktrees: [home], sessions: [], nowMs: NOW + 11 * S }, after.memory).board)[0]!.state).toBe('working');
  });

  it('says nothing of the kind of one that worked when it left the list, or of a later program', () => {
    const working = boardOf({ worktrees: [home], sessions: [{ ...rests, state: 'working' }] });
    expect(boardAgents(boardOf({ worktrees: [home], sessions: [] }, working.memory).board)[0]!.state).toBe('working');
    const { memory } = boardOf({ worktrees: [home], sessions: [rests] });
    const later = worktree('main', { agentProcesses: [{ ...claude(1), startedAt: NOW / 1000 }] });
    expect(boardAgents(boardOf({ worktrees: [later], sessions: [] }, memory).board)[0]!.state).toBe('working');
  });
});
