import { describe, expect, it } from 'vitest';

import type { HarnessImproveState } from '@/shared/lib/harness-improve/tauri-harness-improve';

import { improveOffersKeep } from './use-for-you-sources';

/** Only the fields Improve decides Keep by; the rest of the state does not enter the decision. */
function state(over: Partial<Pick<HarnessImproveState, 'status' | 'managed' | 'memoryFolders'>> = {}): HarnessImproveState {
  return {
    status: { kind: 'checked', done: 0, total: 0, checkedAtMs: 1_000 },
    managed: false,
    memoryFolders: [],
    ...over,
  } as HarnessImproveState;
}

const folder = (id: string, chosen: boolean): HarnessImproveState['memoryFolders'][number] => ({ id, path: `/m/${id}`, notes: 3, changedAtMs: null, chosen });

describe('improveOffersKeep', () => {
  it('offers Keep after a check, with one folder or a chosen one, outside managed settings', () => {
    expect(improveOffersKeep(state())).toBe(true);
    expect(improveOffersKeep(state({ memoryFolders: [folder('a', false)] }))).toBe(true);
    expect(improveOffersKeep(state({ memoryFolders: [folder('a', false), folder('b', true)] }))).toBe(true);
  });

  it('offers none while several memory folders wait for a choice, under managed settings, or before a check', () => {
    expect(improveOffersKeep(state({ memoryFolders: [folder('a', false), folder('b', false)] }))).toBe(false);
    expect(improveOffersKeep(state({ managed: true }))).toBe(false);
    expect(improveOffersKeep(state({ status: { kind: 'due', done: 0, total: 0, checkedAtMs: null } }))).toBe(false);
    expect(improveOffersKeep(state({ status: { kind: 'unsupported', done: 0, total: 0, checkedAtMs: 1_000 } }))).toBe(false);
  });
});
