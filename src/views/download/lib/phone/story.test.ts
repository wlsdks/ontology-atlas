import { describe, expect, it } from 'vitest';
import { follow, storyAt } from './story';

const WAY = Array.from({ length: 1001 }, (_, step) => step / 1000);

describe('storyAt', () => {
  it('never shows two sentences in one place', () => {
    for (const at of WAY) expect(storyAt(at, 0).words.filter(({ seen }) => seen > 0).length, `at ${at}`).toBeLessThanOrEqual(1);
  });

  it('is without a sentence only while one gives way to the next', () => {
    const silent = WAY.filter((at) => storyAt(at, 0).words.every(({ seen }) => seen < 0.5));
    expect(silent.length / WAY.length).toBeLessThan(0.08);
  });

  it('answers the finger from its first move, whatever has come out alone', () => {
    for (const alone of [0, 0.7]) expect(storyAt(0.01, alone).printed).toBeGreaterThan(storyAt(0, alone).printed);
  });

  it('burns only a slip that is wholly out, and takes away only one that has burned', () => {
    for (const at of WAY) {
      const { printed, burnt, flight } = storyAt(at, 0);
      if (burnt > 0) expect(printed).toBe(1);
      if (flight) expect(burnt).toBe(1);
    }
  });

  it('changes paper for card only where both are seen from their edge', () => {
    const turns = WAY.flatMap((at) => storyAt(at, 0).flight ?? []);
    const first = turns.findIndex(({ side }) => side === 'card');
    expect(turns[first - 1]!.turned).toBeGreaterThan(85);
    expect(turns[first]!.turned).toBeLessThan(-85);
    expect(turns.at(-1)).toMatchObject({ side: 'card', gone: 1, stretched: 1, computer: { seen: 1, rises: 0, opened: 1, dark: 0 } });
    expect(turns.at(-1)!.turned).toBeCloseTo(0);
  });
});

describe('follow', () => {
  it('goes as far in one long frame as in two short ones, and arrives', () => {
    expect(follow(0, 1, 32, 40)).toBeCloseTo(follow(follow(0, 1, 16, 40), 1, 16, 40));
    let at = 0;
    for (let frame = 0; frame < 60; frame += 1) at = follow(at, 1, 16, 40);
    expect(at).toBe(1);
  });
});
