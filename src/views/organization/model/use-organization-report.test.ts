import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const reads = vi.hoisted(() => ({
  count: 0,
  pending: [] as Array<(failed: boolean) => void>,
}));

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-organization', () => ({
  nativeOrganizationReport: () => {
    reads.count += 1;
    const read = reads.count;
    return new Promise((resolve, reject) => {
      reads.pending.push((failed) => (failed ? reject(new Error('io')) : resolve({
        basis: { sources: read, claims: read, from: null, to: null },
        measures: [],
        paperAndPractice: [], moreThanOneAnswer: [], heldByNoOne: [], goalsPull: [], notKnown: [], pastDue: [],
        leftOut: { spoken: 0, secondhand: 0, openQuestions: 0, readings: 0, measuresWithoutValue: 0 },
      })));
    });
  },
}));

import { useOrganizationReport } from './use-organization-report';

async function answerReads(failed = false) {
  await act(async () => {
    for (const answer of reads.pending.splice(0)) answer(failed);
    await Promise.resolve();
    await Promise.resolve();
  });
}

function render(overview: object, shown = true, running = false) {
  return renderHook(({ overview: read, shown: open, running: turn }) => useOrganizationReport('/acme', read, open, turn), {
    initialProps: { overview, shown, running },
  });
}

describe('useOrganizationReport reads the report when the view opens and the folder is read again', () => {
  beforeEach(() => {
    reads.count = 0;
    reads.pending = [];
  });

  it('reads nothing while the view is not shown, and once when it opens', async () => {
    const first = {};
    const hook = render(first, false);
    expect(reads.count).toBe(0);
    hook.rerender({ overview: first, shown: true, running: false });
    await answerReads();
    expect(reads.count).toBe(1);
    expect(hook.result.current.report?.basis.sources).toBe(1);
  });

  it('does not read while a turn runs, however the folder is read, and reads once after it', async () => {
    const hook = render({});
    await answerReads();
    hook.rerender({ overview: {}, shown: true, running: true });
    hook.rerender({ overview: {}, shown: true, running: true });
    expect(reads.count).toBe(1);
    // The report as last read stays on screen through the turn.
    expect(hook.result.current.report?.basis.sources).toBe(1);
    const after = {};
    hook.rerender({ overview: after, shown: true, running: false });
    await answerReads();
    expect(reads.count).toBe(2);
    hook.rerender({ overview: after, shown: true, running: false });
    expect(reads.count).toBe(2);
    expect(hook.result.current.report?.basis.sources).toBe(2);
  });

  it('keeps the last report when a re-read fails, and fails only with none to keep', async () => {
    const hook = render({});
    await answerReads(true);
    expect(hook.result.current.failed).toBe(true);
    act(() => hook.result.current.readNow());
    await answerReads();
    expect(hook.result.current.failed).toBe(false);
    act(() => hook.result.current.readNow());
    await answerReads(true);
    expect(hook.result.current.failed).toBe(false);
    expect(hook.result.current.report?.basis.sources).toBe(2);
  });
});
