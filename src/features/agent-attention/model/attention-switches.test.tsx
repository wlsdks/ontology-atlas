import { afterEach, describe, expect, it, vi } from 'vitest';

import { attention, moveFormerAttentionChoices } from './attention-switches';

const KEYS = {
  waiting: 'atlas.feature.agentAttention.waiting',
  finished: 'atlas.feature.agentAttention.finished',
  failed: 'atlas.feature.agentAttention.failed',
  systemNotification: 'atlas.feature.agentAttention.systemNotification',
  sound: 'atlas.feature.agentAttention.sound',
  dock: 'atlas.feature.agentAttention.dock',
  moru: 'atlas.feature.agentAttention.moru',
  moruNews: 'atlas.feature.agentAttention.moruNews',
  moruShows: 'atlas.feature.agentAttention.moruShows',
};
const values = (of: typeof attention) => Object.fromEntries(Object.entries(of).map(([setting, onOff]) => [setting, onOff.read()]));
const all = (value: boolean) => Object.fromEntries(Object.keys(KEYS).map((setting) => [setting, value]));

afterEach(() => window.localStorage.clear());

describe('the background notices a person chose', () => {
  it('are all on, without a sound, for a person who chose nothing', () => {
    expect(values(attention)).toEqual({ ...all(true), sound: false });
  });

  it('are found where they stand, by the exact keys a release has written', () => {
    for (const key of Object.values(KEYS)) window.localStorage.setItem(key, 'off');
    expect(values(attention)).toEqual(all(false));
  });
});

describe('the five choices kept before the feature had its folder', () => {
  const FORMER_KEYS = Object.keys(KEYS).map((setting) => `atlas.agentAttention.${setting}`);

  it('are read as they were by the first reader of a new start, and the old keys go', async () => {
    for (const key of FORMER_KEYS) window.localStorage.setItem(key, 'off');
    vi.resetModules();
    const fresh = await import('./attention-switches');
    expect(values(fresh.attention)).toEqual(all(false));
    expect(Object.keys(window.localStorage).filter((key) => FORMER_KEYS.includes(key))).toEqual([]);
  });

  it('move once: a later start leaves what the person chose since', () => {
    window.localStorage.setItem('atlas.agentAttention.dock', 'off');
    moveFormerAttentionChoices();
    attention.dock.write(true);
    moveFormerAttentionChoices();
    expect(attention.dock.read()).toBe(true);
  });

  it('take what an older build stored since, over the choice before it', () => {
    attention.dock.write(true);
    window.localStorage.setItem('atlas.agentAttention.dock', 'off');
    moveFormerAttentionChoices();
    expect(attention.dock.read()).toBe(false);
  });
});
