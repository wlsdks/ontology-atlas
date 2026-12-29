import { describe, expect, it } from 'vitest';

import type { TicketFile } from '@/shared/contract/tickets';

import { fileAt } from '../ticket.fixture';
import type { StepOfTicket } from '../steps-of-ticket';
import { checksSinceEdit } from './checks-since-edit';
import { stepOf } from './step.fixture';

const changedAt = (path: string, ms: number): TicketFile => ({ ...fileAt(path), changedAt: new Date(ms).toISOString() });
const test = (startedAtMs: number, patch: Partial<Parameters<typeof stepOf>[0]> = {}) => stepOf({ kind: 'test', startedAtMs, ...patch });
const newestFirst = (...steps: StepOfTicket[]) => steps.toSorted((one, other) => other.step.startedAtMs - one.step.startedAtMs);
const stands = (files: TicketFile[], ...steps: StepOfTicket[]) => checksSinceEdit(files, newestFirst(...steps))?.rows.map((row) => `${row.kind} ${row.stands}`);

describe('checksSinceEdit', () => {
  const edited = [changedAt('a.ts', 10_000), changedAt('b.ts', 50_000)];

  it('counts from the file that changed last', () => {
    expect(checksSinceEdit(edited, [])).toMatchObject({ edited: { file: { path: 'b.ts' }, atMs: 50_000 }, rows: [] });
    expect(checksSinceEdit([fileAt('gone.ts')], [test(60_000)])).toBeNull();
  });

  it('asks for a new run where a shell command changed a file after the check, though no step says that it edits', () => {
    const steps = [test(60_000), stepOf({ words: 'sed -i s/a/b/ a.ts', startedAtMs: 70_000 })];
    expect(stands(edited, ...steps)).toEqual(['test passed']);
    expect(stands([changedAt('a.ts', 71_000), edited[1]!], ...steps)).toEqual(['test outdated']);
  });

  it('asks for a new run where a file changed while the check ran', () => {
    expect(stands(edited, test(48_000))).toEqual(['test outdated']);
  });

  it('has a row for each kind there was, by its newest run', () => {
    expect(stands(edited, test(60_000, { failed: true }), test(70_000), stepOf({ kind: 'lint', words: 'pnpm lint', startedAtMs: 20_000 }), stepOf({ kind: 'typecheck', words: 'pnpm typecheck', startedAtMs: 80_000, tookMs: null }), stepOf({ kind: 'build', words: 'pnpm build', startedAtMs: 81_000 }))).toEqual(['test passed', 'typecheck running', 'lint outdated']);
  });

  it('does not let one test that passed hide another that failed', () => {
    const failed = test(60_000, { words: 'pnpm vitest a', failed: true });
    const passed = test(70_000, { words: 'pnpm vitest b' });
    expect(stands(edited, failed, passed)).toEqual(['test failed']);
    expect(stands(edited, failed, passed, test(80_000, { words: 'pnpm vitest a' }))).toEqual(['test passed']);
    expect(stands([changedAt('b.ts', 65_000)], failed, passed)).toEqual(['test passed']);
  });

  it('knows a failure of before the page opened by its words, once the command passes', () => {
    expect(stands(edited, test(60_000, { failed: true, command: null }), test(70_000, { command: 'cd web && pnpm test' }))).toEqual(['test passed']);
  });
});
