import { describe, expect, it } from 'vitest';

import { FILE_PATH_BYTES_MAX, FILES_PER_QUESTION_MAX } from '@/shared/lib/open-vault/evidence-protocol';

import { toolRowOf, withToolUpdate } from './tool-row';

const call = (locations: unknown) => toolRowOf({ toolCallId: 'c', kind: 'edit', title: 'Edit', locations }, false);

describe('the files a tool call names', () => {
  it('reach the row with their lines, and an update replaces them', () => {
    const row = call([{ path: '/repo/src/a.ts', line: 12 }, { path: '/repo/src/b.ts' }]);
    expect(row.locations).toEqual([{ path: '/repo/src/a.ts', line: 12 }, { path: '/repo/src/b.ts', line: null }]);

    expect(withToolUpdate(row, { status: 'completed' }, false).locations).toEqual(row.locations);
    expect(withToolUpdate(row, { locations: null }, false).locations).toEqual(row.locations);
    expect(withToolUpdate(row, { locations: [{ path: 'src/c.ts', line: 0 }] }, false).locations).toEqual([{ path: 'src/c.ts', line: 0 }]);
    expect(withToolUpdate(row, { locations: [] }, false).locations).toBeUndefined();
  });

  it('are left out when the agent sends something else', () => {
    const sent = [null, 'src/a.ts', { line: 3 }, { path: ' ' }, { path: 7 }, { path: 'src/\u202Est.a' }, { path: 'a\nb.ts' }, { path: 'src/a.ts', line: -1 }, { path: 'src/b.ts', line: '4' }];
    expect(call(sent).locations).toEqual([{ path: 'src/a.ts', line: null }, { path: 'src/b.ts', line: null }]);
    for (const nothing of [undefined, null, 'src/a.ts', { path: 'src/a.ts' }, []]) expect(call(nothing)).not.toHaveProperty('locations');
  });

  it('leave out a path longer than Rust reads, counted in bytes', () => {
    const whole = `src/${'a'.repeat(FILE_PATH_BYTES_MAX - 7)}.ts`;
    const korean = `src/${'가'.repeat(FILE_PATH_BYTES_MAX / 2)}.ts`;
    expect(call([{ path: `${whole}x` }, { path: korean }, { path: whole }]).locations).toEqual([{ path: whole, line: null }]);
  });

  it('stop at the most one question about files may name', () => {
    const many = Array.from({ length: FILES_PER_QUESTION_MAX + 5 }, (_, at) => ({ path: `src/${at}.ts` }));
    expect(call(many).locations).toHaveLength(FILES_PER_QUESTION_MAX);
  });
});

describe('a command that was refused', () => {
  const exit = (code: unknown) => ({ _meta: { terminal_exit: { exit_code: code, signal: null, terminal_id: 'c' } } });
  const failed = (told: Record<string, unknown> = {}) => toolRowOf({ toolCallId: 'c', kind: 'execute', title: 'ls', status: 'failed', ...told }, false);

  it('is told from one that failed or was stopped by its exit, live and as Codex tells its history', () => {
    const live = toolRowOf({ toolCallId: 'c', kind: 'execute', title: 'ls', status: 'pending' }, false);
    for (const [code, refused] of [[null, true], [1, undefined], [-1, undefined], [undefined, undefined]] as const) {
      expect(withToolUpdate(live, { status: 'failed', ...exit(code) }, false).refused, `live ${code}`).toBe(refused);
      expect(withToolUpdate(failed(), exit(code), false).refused, `history ${code}`).toBe(refused);
      expect(failed(exit(code)).refused, `at once ${code}`).toBe(refused);
    }
  });

  it('is no word of a call that did not fail, such as one a Stop took back', () => {
    for (const status of ['completed', 'cancelled', 'in_progress']) {
      expect(withToolUpdate(failed(), { status, ...exit(null) }, false).refused, status).toBeUndefined();
    }
  });
});
