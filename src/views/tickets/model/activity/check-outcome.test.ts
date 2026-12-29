import { describe, expect, it } from 'vitest';

import { endsWithItsCheck, outcomeOf, SENT_OFF_WITHIN_MS } from './check-outcome';
import { stepOf } from './step.fixture';

const check = { kind: 'test', startedAtMs: 0 } as const;

describe('endsWithItsCheck', () => {
  it.each(['pnpm test', '  pnpm test\n', 'cd web && pnpm test', 'pnpm typecheck && pnpm test', 'pnpm test 2>&1', 'pnpm test > out.txt 2>&1', 'pnpm test &> out.txt', 'CI=1 timeout 60 pnpm test'])('holds for %j', (command) => {
    expect(endsWithItsCheck(command)).toBe(true);
  });

  it.each([
    'pnpm test | tail -5', 'pnpm test 2>&1 | tail', 'pnpm test |& tee log', 'pnpm test; echo done', 'pnpm test || true', 'pnpm test\necho done', 'pnpm test\r\necho done', 'pnpm test &', 'pnpm test && echo ok &',
    '! pnpm test', 'cd web && ! pnpm test', "bash -c 'pnpm test | tail'", "bash -c '! pnpm test'", 'if pnpm test; then echo ok; fi', 'pnpm test "$(git diff --name-only | head)"',
  ])('does not for %j', (command) => {
    expect(endsWithItsCheck(command)).toBe(false);
  });
});

describe('outcomeOf', () => {
  it('says that a check passed where nothing hides a failure', () => {
    expect(outcomeOf(stepOf(check))).toBe('passed');
  });

  it.each([
    ['its whole command was never seen', { command: null }],
    ['a pipe follows it', { command: 'pnpm test | tail -5' }],
    ['it is no check', { kind: null }],
    ['it is a build', { kind: 'build' }],
    ['it ran in the background', { place: 'left-behind' }],
    ['it ended as soon as one sent to the background', { tookMs: SENT_OFF_WITHIN_MS - 1 }],
  ] as const)('does not where %s', (_, patch) => {
    expect(outcomeOf(stepOf({ ...check, ...patch }))).toBe('not-known');
  });

  it('says that it failed whatever its command, and that it runs until it ends', () => {
    expect(outcomeOf(stepOf({ ...check, failed: true, command: null }))).toBe('failed');
    expect(outcomeOf(stepOf({ ...check, tookMs: null }))).toBe('running');
    expect(outcomeOf(stepOf({ ...check, tookMs: 20, place: 'behind' }))).toBe('running');
  });
});
