import { afterEach, describe, expect, it } from 'vitest';

import { clearRetiredFeatureKeys } from './retired-feature-keys';

const DAY = 24 * 60 * 60 * 1000;
const DAY_0 = Date.UTC(2026, 11, 24);
const CHOICE = 'atlas.feature.probe.sound';
const RECORD = 'atlas.features.unlistedSince';

const choice = () => window.localStorage.getItem(CHOICE);
const start = (day: number, ...listed: string[]) => clearRetiredFeatureKeys(listed, DAY_0 + day * DAY);

afterEach(() => window.localStorage.clear());

describe('the stored keys of a feature that left the list', () => {
  it('keeps the choice of a feature that is out and back within 30 days, and counts afresh the next time', () => {
    window.localStorage.setItem(CHOICE, 'off');
    start(0);
    start(29);
    start(29.5, 'probe');
    expect(choice()).toBe('off');
    start(40);
    start(69);
    expect(choice()).toBe('off');
  });

  it('clears it on day 31, with the record, and nothing else', () => {
    window.localStorage.setItem(CHOICE, 'off');
    window.localStorage.setItem('atlas.feature.probeTwo.sound', 'off');
    window.localStorage.setItem('atlas.agentActivity.status', 'off');
    start(0, 'probeTwo');
    start(31, 'probeTwo');
    expect(Object.keys(window.localStorage).sort()).toEqual(['atlas.agentActivity.status', 'atlas.feature.probeTwo.sound']);
  });

  it('counts from the first start without the feature, so a month away takes nothing', () => {
    window.localStorage.setItem(CHOICE, 'off');
    start(0, 'probe');
    start(45);
    expect(choice()).toBe('off');
    start(76);
    expect(choice()).toBeNull();
  });

  it('loses nothing to an older build opened now and then beside the newer one', () => {
    window.localStorage.setItem(CHOICE, 'off');
    for (let day = 0; day < 120; day += 20) {
      start(day);
      start(day + 1, 'probe');
    }
    start(120);
    expect(choice()).toBe('off');
  });

  it.each([
    ['is cut short', '{"probe":'],
    ['holds no time', '{"probe":"long ago"}'],
    ['is no record', 'null'],
    ['comes from a clock that ran ahead', JSON.stringify({ probe: DAY_0 + 400 * DAY })],
  ])('removes nothing when the record %s, and counts from now', (_, raw) => {
    window.localStorage.setItem(CHOICE, 'off');
    window.localStorage.setItem(RECORD, raw);
    start(0);
    expect(choice()).toBe('off');
    start(29);
    expect(choice()).toBe('off');
    start(31);
    expect(choice()).toBeNull();
  });
});
