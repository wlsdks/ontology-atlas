import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { overview } from './organization-overview.fixture';

const reads = vi.hoisted(() => ({
  started: 0,
  inFlight: 0,
  mostInFlight: 0,
  pending: [] as Array<() => void>,
}));

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-organization', () => ({
  nativeOrganizationOverview: () => {
    reads.started += 1;
    reads.inFlight += 1;
    reads.mostInFlight = Math.max(reads.mostInFlight, reads.inFlight);
    return new Promise((resolve) => {
      reads.pending.push(() => {
        reads.inFlight -= 1;
        resolve(overview());
      });
    });
  },
}));

import { OVERVIEW_SETTLE_MS, useOrganizationOverview } from './use-organization-overview';

/** Answers every read in flight, and lets what they start in turn begin. */
async function answerReads() {
  await act(async () => {
    for (const answer of reads.pending.splice(0)) answer();
    await Promise.resolve();
  });
}

function render(turnRunning = false) {
  return renderHook(({ stamp, running }) => useOrganizationOverview('/acme', stamp, running), {
    initialProps: { stamp: 0 as unknown, running: turnRunning },
  });
}

describe('useOrganizationOverview reads a folder once per burst of changes', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    Object.assign(reads, { started: 0, inFlight: 0, mostInFlight: 0, pending: [] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('reads the folder when it opens, then once for a burst of manifest changes, after the last', async () => {
    const hook = render();
    expect(reads.started).toBe(1);
    await answerReads();
    for (const stamp of [1, 2, 3]) {
      hook.rerender({ stamp, running: false });
      act(() => vi.advanceTimersByTime(OVERVIEW_SETTLE_MS - 50));
    }
    expect(reads.started).toBe(1);
    act(() => vi.advanceTimersByTime(OVERVIEW_SETTLE_MS));
    expect(reads.started).toBe(2);
  });

  it('does not read on manifest changes while a turn of the folder runs; the turn reads once at its end', async () => {
    const hook = render(true);
    await answerReads();
    for (const stamp of [1, 2, 3]) hook.rerender({ stamp, running: true });
    act(() => vi.advanceTimersByTime(OVERVIEW_SETTLE_MS * 4));
    expect(reads.started).toBe(1);
    hook.rerender({ stamp: 3, running: false });
    act(() => vi.advanceTimersByTime(OVERVIEW_SETTLE_MS * 4));
    expect(reads.started).toBe(1);
    void act(() => void hook.result.current.readNow());
    expect(reads.started).toBe(2);
  });

  it('never has two reads in flight: requests made during one share the single read after it', async () => {
    const hook = render();
    let answers: Array<unknown> = [];
    await act(async () => {
      const later = [hook.result.current.readNow(), hook.result.current.readNow(), hook.result.current.readNow()];
      void Promise.all(later).then((values) => { answers = values; });
    });
    expect(reads.mostInFlight).toBe(1);
    await answerReads();
    await answerReads();
    await answerReads();
    expect(reads.started).toBe(2);
    expect(reads.mostInFlight).toBe(1);
    expect(answers).toHaveLength(3);
  });
});
