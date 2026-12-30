import { describe, expect, it } from 'vitest';

import type { LastLeft, RunningAgent } from './running-board';
import { EMPTY_SESSION_REGISTRY, forgetSessions, NUMBER_KEPT_MS, numbersOnly, registerSessions, registryAfterReload, reservedOf, withoutSessionNames, type SessionRegistry } from './session-registry';

const AT = 1_766_400_000_000;
/** One session's program by its pid, started `pid` seconds into the day. */
const agent = (pid: number, over: Partial<RunningAgent> = {}) =>
  ({ key: `agent:${pid}`, pid, startedAtMs: AT + pid * 1000, name: `Sample ${pid}`, worktreeIds: [`own-${pid}`], line: { kind: 'noStep', sinceMs: null }, ...over }) as RunningAgent;
const marks = (registry: SessionRegistry) => registry.sessions.map(({ agent: { pid }, key, number, hue }) => ({ pid, key, number, hue }));

describe('registerSessions', () => {
  it('numbers the sessions found together by when they started', () => {
    const registry = registerSessions(EMPTY_SESSION_REGISTRY, [agent(30), agent(10), agent(20)], AT);
    expect(marks(registry)).toEqual([
      { pid: 10, key: 'k1', number: 1, hue: 1 },
      { pid: 20, key: 'k2', number: 2, hue: 2 },
      { pid: 30, key: 'k3', number: 3, hue: 3 },
    ]);
  });

  it('recolours and renumbers nobody while seven sessions come and go', () => {
    const seen = new Map<number | null, string>();
    let registry = EMPTY_SESSION_REGISTRY;
    const rounds = [[1], [1, 2, 3], [1, 2, 3, 4, 5, 6, 7], [2, 4, 6, 7], [4, 6, 7], [7], [1, 7]];
    rounds.forEach((pids, minute) => {
      registry = registerSessions(registry, pids.map(pid => agent(pid)), AT + minute * 60_000);
      for (const { pid, key, number, hue } of marks(registry)) {
        const mark = `${key} ${number} ${hue}`;
        expect(seen.get(pid) ?? mark).toBe(mark);
        seen.set(pid, mark);
      }
    });
    expect(marks(registry).map(({ hue }) => hue)).toEqual([1, 2, 3, 4, 5, null, null]);
  });

  it('keeps every worktree a session was seen at work in, also after a read names it no more and after it ended', () => {
    const inside = (...worktreeIds: string[]) => agent(1, { worktreeIds });
    let registry = registerSessions(EMPTY_SESSION_REGISTRY, [inside('own')], AT);
    registry = registerSessions(registry, [inside('own', 'other')], AT + 1_000);
    registry = registerSessions(registry, [inside('own')], AT + 100_000);
    registry = registerSessions(registry, [], AT + 101_000);
    expect(registry.sessions.map(({ workedIn }) => workedIn)).toEqual([['own', 'other']]);
  });

  it('frees a number 15 minutes after its session ended, never its key', () => {
    let registry = registerSessions(EMPTY_SESSION_REGISTRY, [agent(1), agent(2)], AT);
    registry = registerSessions(registry, [agent(2)], AT);
    registry = registerSessions(registry, [agent(2), agent(3)], AT + NUMBER_KEPT_MS - 1);
    expect(marks(registry).map(({ pid, number }) => [pid, number])).toEqual([[1, 1], [2, 2], [3, 3]]);
    registry = registerSessions(registry, [agent(2), agent(3), agent(4)], AT + NUMBER_KEPT_MS);
    expect(marks(registry).map(({ pid, number, key }) => [pid, number, key])).toEqual([[4, 1, 'k4'], [2, 2, 'k2'], [3, 3, 'k3']]);
  });

  it('keeps the number of an ended session the list still draws', () => {
    const ended = agent(1, { line: { kind: 'ended', endedAtMs: AT, files: null, sinceMs: null } });
    const registry = registerSessions(registerSessions(EMPTY_SESSION_REGISTRY, [agent(1)], AT), [ended], AT + 3 * NUMBER_KEPT_MS);
    expect(registry.sessions).toMatchObject([{ key: 'k1', number: 1, endedAtMs: AT }]);
  });

  it('keeps an ended session for as long as it is on show', () => {
    const left = registerSessions(registerSessions(EMPTY_SESSION_REGISTRY, [agent(1), agent(2)], AT), [], AT);
    const later = (openKey: string | null) => registerSessions(left, [], AT + 2 * NUMBER_KEPT_MS, undefined, openKey).sessions.map(({ key }) => key);
    expect([later('k2'), later(null)]).toEqual([['k2'], []]);
  });

  it('calls a program the list dropped by the name it had, until names go off, and a branch by itself', () => {
    const named = registerSessions(EMPTY_SESSION_REGISTRY, [agent(1, { isListed: true, branch: 'feat/a' })], AT);
    const unlisted = agent(1, { isListed: false, name: null, branch: 'feat/a' });
    const dropped = registerSessions(registerSessions(named, [unlisted], AT + 1000), [{ ...unlisted }], AT + 2000);
    expect(dropped.sessions.map(({ name }) => name)).toEqual(['Sample 1']);
    expect(withoutSessionNames(dropped).sessions.map(({ name }) => name)).toEqual(['feat/a']);
    const never = registerSessions(EMPTY_SESSION_REGISTRY, [unlisted], AT);
    expect(registerSessions(never, [{ ...unlisted, branch: 'feat/b' }], AT).sessions.map(({ name }) => name)).toEqual(['feat/b']);
  });

  it('ends a session when it was last at work, not when that was read, and by no other program of its pid', () => {
    const working = registerSessions(EMPTY_SESSION_REGISTRY, [agent(1)], AT);
    const last = (startedAtMs: number) => new Map([['agent:1', { agent: { lastHereMs: AT + 5000 }, startedAtMs, worktrees: [] } as unknown as LastLeft]]);
    const endedAt = (startedAtMs: number) => registerSessions(working, [], AT + 600_000, last(startedAtMs)).sessions.map(({ endedAtMs }) => endedAtMs);
    expect(endedAt(AT + 1000)).toEqual([AT + 5000]);
    expect(endedAt(AT + 9000)).toEqual([AT + 600_000]);
  });

  it('keeps the tool uses of a session that ended while the page was left, and of no later program of its pid', () => {
    const uses = [{ atMs: AT, count: 2 }];
    const working = registerSessions(EMPTY_SESSION_REGISTRY, [agent(1, { isListed: true, toolUsesPer20s: uses })], AT);
    const ended = agent(1, { isListed: false, toolUsesPer20s: [], line: { kind: 'ended', endedAtMs: AT, files: null, sinceMs: null } });
    const opened = registerSessions(numbersOnly(working), [ended], AT + 1000);
    expect(opened.sessions).toMatchObject([{ key: 'k1', endedAtMs: AT, toolUsesPer20s: uses }]);
    expect(registerSessions(opened, [ended], AT + 2000)).toBe(opened);
    const later = registerSessions(opened, [agent(1, { startedAtMs: AT + 900_000, isListed: true, toolUsesPer20s: [] })], AT + 3000);
    expect(later.sessions.map(({ toolUsesPer20s }) => toolUsesPer20s)).toEqual([uses, []]);
  });

  it('takes a program that reuses a pid as another session', () => {
    const first = registerSessions(EMPTY_SESSION_REGISTRY, [agent(1)], AT);
    const second = registerSessions(first, [agent(1, { startedAtMs: AT + 900_000 })], AT + 900_001);
    expect(second.sessions.map(({ key, number, endedAtMs }) => [key, number, endedAtMs])).toEqual([['k1', 1, AT + 900_001], ['k2', 2, null]]);
  });

  it('answers itself when a read says nothing new', () => {
    const agents = [agent(1), agent(2)];
    const registry = registerSessions(EMPTY_SESSION_REGISTRY, agents, AT);
    expect(registerSessions(registry, agents, AT + 5000)).toBe(registry);
  });

  it('gives no key twice after the sessions of another repository', () => {
    const registry = forgetSessions(registerSessions(EMPTY_SESSION_REGISTRY, [agent(1), agent(2)], AT));
    expect(marks(registerSessions(registry, [agent(3)], AT))).toEqual([{ pid: 3, key: 'k3', number: 1, hue: 1 }]);
  });

  it('keeps no command, question or task of a session that left, and its name only while names are on', () => {
    const step = { step: { tool: 'Bash', line: { words: ['PLANTED'] } }, programs: [], running: true };
    const busy = agent(1, {
      name: 'NAMED',
      branch: 'feat/a',
      line: { kind: 'step', step, sinceMs: AT, tookMs: null, noCpuSinceMs: null },
      ask: { kind: 'outside', question: 'PLANTED' },
      allSubagents: [{ number: 1, task: 'PLANTED', step }],
      background: [step],
      recent: [step.step],
      heardFrom: [{ fromPid: 42, atMs: 1 }],
    } as unknown as Partial<RunningAgent>);
    const working = registerSessions(EMPTY_SESSION_REGISTRY, [busy], AT);
    const left = registerSessions(working, [], AT + 1000);
    expect(JSON.stringify(left)).not.toContain('PLANTED');
    expect(left.sessions).toMatchObject([{ key: 'k1', number: 1, name: 'NAMED', endedAtMs: AT + 1000, agent: { heardFrom: [] } }]);

    expect(withoutSessionNames(left).sessions).toMatchObject([{ key: 'k1', name: 'feat/a', agent: { name: null } }]);
    expect(withoutSessionNames(withoutSessionNames(left))).toEqual(withoutSessionNames(left));

    const kept = numbersOnly(working);
    expect(JSON.stringify(kept)).not.toMatch(/PLANTED|NAMED/);
    expect(marks(registerSessions(kept, [busy], AT + 2000))).toEqual(marks(working));
  });

  it('stands still with names off while an Atlas conversation waits', () => {
    const agents = [agent(1, { tool: 'atlas', name: 'Claude Code' })];
    const registry = withoutSessionNames(registerSessions(EMPTY_SESSION_REGISTRY, agents, AT));
    expect(registerSessions(withoutSessionNames(registry), agents, AT)).toBe(registry);
  });
});

describe('a reload of the page', () => {
  const reload = (registry: SessionRegistry, atMs = AT) => registryAfterReload(JSON.parse(JSON.stringify(reservedOf(registry))), atMs);
  const before = () => registerSessions(registerSessions(EMPTY_SESSION_REGISTRY, [agent(1), agent(2), agent(3)], AT), [agent(2), agent(3)], AT);

  it('gives each session its number, colour and key back, in whatever order they are read', () => {
    let registry = registerSessions(reload(before()), [agent(3)], AT);
    registry = registerSessions(reload(registry), [agent(3), agent(4)], AT);
    registry = registerSessions(registry, [agent(2), agent(3), agent(4)], AT);
    expect(marks(registry)).toEqual([
      { pid: 2, key: 'k2', number: 2, hue: 2 },
      { pid: 3, key: 'k3', number: 3, hue: 3 },
      { pid: 4, key: 'k4', number: 4, hue: 4 },
    ]);
  });

  it('waits for the repository, which a reloaded page may read only later', () => {
    const registry = registerSessions(forgetSessions(reload(before())), [agent(3)], AT);
    expect(marks(registry)).toEqual([{ pid: 3, key: 'k3', number: 3, hue: 3 }]);
  });

  it('gives a later program under the same pid a number of its own', () => {
    const later = agent(2, { startedAtMs: AT + 60_000 });
    expect(marks(registerSessions(reload(before()), [later], AT))).toEqual([{ pid: 2, key: 'k4', number: 4, hue: 4 }]);
  });

  it('frees a number nobody came back for after 15 minutes', () => {
    const registry = registerSessions(reload(before()), [agent(3)], AT + NUMBER_KEPT_MS);
    expect(registry.reserved).toBeUndefined();
    expect(marks(registerSessions(registry, [agent(3), agent(5), agent(6)], AT + NUMBER_KEPT_MS)).map(({ number }) => number)).toEqual([1, 2, 3]);
  });

  it('stores no name, folder or branch, and starts anew from what it cannot read', () => {
    const registry = registerSessions(EMPTY_SESSION_REGISTRY, [agent(1, { branch: 'fix/sample', folder: '/sample/repo' })], AT);
    expect(JSON.stringify(reservedOf(registry))).toBe(`{"next":2,"numbers":[{"agent":"agent:1","startedAtMs":${AT + 1000},"key":"k1","number":1}]}`);
    for (const stored of [undefined, null, 'x', { next: 2 }, { next: 2, numbers: [{ key: 'k1' }] }]) expect(registryAfterReload(stored, AT)).toBe(EMPTY_SESSION_REGISTRY);
  });
});
