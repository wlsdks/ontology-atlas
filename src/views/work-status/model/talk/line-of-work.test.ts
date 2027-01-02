import { describe, expect, it } from 'vitest';

import { LABEL_GAP, lineOfWork, WIDE, type Stop, type WorkPart, type WorkStep } from './line-of-work';

const step = (does: WorkStep['does'], at: number | null, to: number | null, patch: Partial<WorkStep> = {}): WorkStep => ({ does, at, to, files: [], asked: null, stop: null, ...patch });
const look = (file: string, at: number, to: number) => step('look', at, to, { files: [file] });
const edit = (file: string, at: number, to: number) => step('edit', at, to, { files: [file] });
const check = (outcome: 'passed' | 'failed' | 'not-known', tests: number | null = null): Stop => ({ is: 'check', kind: 'test', outcome, tests, stillStands: false });
const tested = (at: number, to: number, stop: Stop) => step('run', at, to, { stop });
const allowed = (at: number, to: number, patch: Partial<WorkStep> = {}) => step('run', at, to, { asked: { answer: 'allowed', what: 'command' }, ...patch });

/** As wide as a short label is. */
const widthOf = () => 64;
const draw = (steps: readonly WorkStep[], took: number, waits: number | null = null, wide?: number) => lineOfWork({ steps, took, waits }, { widthOf, wide });
const lineFor = (...of: Parameters<typeof draw>) => {
  const line = draw(...of);
  if (line.form !== 'line') throw new Error(`drawn as ${line.form}`);
  return line;
};
const nameOf = (part: WorkPart) => (part.is === 'stop' ? (part.stop.is === 'check' ? part.stop.outcome : part.stop.is) : part.is);

/** Fourteen steps in five and a half minutes: read, changed, failed, mended, asked and passed. */
const COUPON = [
  look('total.ts', 6, 8), look('CartPage.tsx', 9, 11), look('rules.ts', 12, 14), step('look', 16, 19),
  edit('rules.ts', 41, 44), edit('total.ts', 58, 62), edit('CartPage.tsx', 84, 89), edit('CouponField.tsx', 112, 118),
  tested(121, 158, check('failed')),
  look('shipping.ts', 166, 168), edit('total.ts', 183, 186), edit('total.test.ts', 205, 210),
  allowed(214, 266), tested(270, 305, check('passed', 24)),
];

describe('the form', () => {
  it('is none where nothing was done and nothing is asked', () => {
    expect(draw([], 900)).toEqual({ form: 'nothing' });
    expect(draw([], 0, 4)).toMatchObject({ form: 'words', shown: [{ is: 'waits' }] });
  });

  it.each<[string, readonly WorkStep[], number]>([
    ['the time of one step is not known', COUPON.with(3, step('look', 16, null)), 328],
    ['there are three steps', COUPON.slice(0, 3), 328],
    ['it took half a minute less a second', COUPON.slice(0, 4), 29],
  ])('is words where %s', (_, steps, took) => {
    expect(draw(steps, took).form).toBe('words');
  });

  it('is a line from four steps and half a minute on', () => {
    expect(draw(COUPON.slice(0, 4), 30).form).toBe('line');
  });
});

describe('in words', () => {
  it('names every part in the order it was done', () => {
    const line = draw(COUPON.slice(0, 9).map((each) => ({ ...each, at: null })), 328, null, 900);
    expect(line.form === 'words' && line.shown.map(nameOf)).toEqual(['looks', 'edits', 'failed']);
  });

  it('leaves out what matters least where the line is too narrow, and never the last one', () => {
    const shownAt = (wide: number) => {
      const line = draw(COUPON.slice(0, 9).map((each) => ({ ...each, at: null })), 328, null, wide);
      return line.form === 'words' ? line.shown.map(nameOf) : null;
    };
    expect([shownAt(151), shownAt(150), shownAt(40)]).toEqual([['edits', 'failed'], ['failed'], ['failed']]);
  });
});

describe('the line', () => {
  it.each([[300, 600], [318, 636], [319, 478.5], [636, 636], [637, 477.75], [6480, 607.5]])('is as long as the largest step of its scale lets %i s be', (took, length) => {
    expect(lineFor(COUPON.slice(0, 8), took).length).toBe(length);
  });

  it('says first what weighs most: the last check, the failures, the questions and the largest change', () => {
    const { labels } = lineFor(COUPON, 328);
    expect(labels.map(({ part }) => nameOf(part))).toEqual(['passed', 'failed', 'asked', 'edits']);
    expect(labels.find(({ part }) => part.is === 'edits')!.part).toMatchObject({ count: 4, files: ['rules.ts', 'total.ts', 'CartPage.tsx', 'CouponField.tsx'] });
  });

  it('draws no more than a minute of a question, however long the person was away', () => {
    const away = COUPON.map((each, at) => (at < 12 ? each : at === 12 ? { ...each, to: each.to! + 28_800 } : { ...each, at: each.at! + 28_800, to: each.to! + 28_800 }));
    expect(lineFor(away, 328 + 28_800).length).toBeCloseTo(336 * 1.5);
  });

  it('leaves the same absence out once where two questions stood side by side', () => {
    const both = [...COUPON.slice(0, 4), allowed(100, 1000), allowed(110, 1010), edit('a.ts', 1020, 1024)];
    const { length, marks } = lineFor(both, 1030);
    expect(length).toBe((1030 - 850) * 2);
    expect(marks.every(({ left, width }) => left >= 0 && left + width <= length)).toBe(true);
  });

  it('draws the end of a command that was allowed and failed behind its question', () => {
    const { marks, labels } = lineFor([...COUPON.slice(0, 8), allowed(214, 266, { stop: check('failed', 1) })], 300);
    expect(marks.slice(-2).map(({ is, left, width }) => [is, left, width])).toEqual([['asked', 428, 86], ['stop', 516, 16]]);
    expect(labels.slice(0, 2).map(({ part }) => nameOf(part))).toEqual(['failed', 'asked']);
  });

  it('ends at the question that waits, with room for its ring', () => {
    const { waitsAt, labels, length } = lineFor(COUPON.slice(0, 12), 210, 318);
    expect([length, waitsAt]).toEqual([477, 479]);
    expect(nameOf(labels[0]!.part)).toBe('waits');
  });

  it('draws only stops, questions and changes of more than forty steps', () => {
    const many = Array.from({ length: 41 }, (_, at) => (at % 2 === 0 ? look('a.ts', at * 10, at * 10 + 2) : step('run', at * 10, at * 10 + 2)));
    expect(lineFor(many.slice(0, 40), 420).marks.length).toBeGreaterThan(0);
    const { marks, labels, parts } = lineFor([...many, edit('b.ts', 420, 424)], 430);
    expect([marks.map(({ is }) => is), labels.length, parts.length]).toEqual([['edit'], 1, 3]);
  });
});

/** The same every time, so that what fails can be looked at. */
function drawnByChance(rounds: number, each: (steps: WorkStep[], took: number, wide: number) => void) {
  let seed = 11;
  const chance = () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;
  for (let round = 0; round < rounds; round += 1) {
    const count = Math.floor(chance() * (chance() < 0.2 ? 400 : 40));
    const steps: WorkStep[] = [];
    let now = chance() * 5;
    for (let at = 0; at < count; at += 1) {
      const lasts = chance() < 0.05 ? chance() * 3600 : chance() * 30;
      const kind = chance();
      steps.push(
        kind < 0.4 ? look(`f${at % 9}.ts`, now, now + lasts)
        : kind < 0.7 ? edit(`e${at % 13}.ts`, now, now + lasts)
        : kind < 0.8 ? tested(now, now + lasts, check(chance() < 0.5 ? 'failed' : 'passed'))
        : kind < 0.86 ? allowed(now, now + lasts * (chance() < 0.3 ? 900 : 1), kind < 0.83 ? {} : { stop: check('passed') })
        : step('run', now, now + lasts, { stop: chance() < 0.1 ? { is: 'failed', what: 'command' } : null }),
      );
      now = steps.at(-1)!.to! + chance() * 40 - (chance() < 0.1 ? lasts / 2 : 0);
    }
    each(steps, steps.reduce((last, { to }) => Math.max(last, to!), now) + 1, chance() < 0.3 ? 300 : WIDE);
  }
}

it('lets no mark and no label touch another one or leave the line, whatever was done', () => {
  const faults = new Set<string>();
  drawnByChance(4_000, (steps, took, wide) => {
    const line = draw(steps, took, null, wide);
    if (line.form !== 'line') return;
    if (line.length > wide) faults.add('the line is too long');
    for (const [what, gap, all] of [['label', LABEL_GAP, line.labels], ['mark', 0, line.marks]] as const) {
      const inOrder = [...all].sort((one, other) => one.left - other.left);
      inOrder.forEach(({ left, width }, at) => {
        const next = inOrder[at + 1];
        if (left < 0 || left + width > wide + 0.01) faults.add(`a ${what} leaves the line`);
        if (next && next.left < left + width + gap - 0.01) faults.add(`two ${what}s touch`);
      });
    }
  });
  expect([...faults]).toEqual([]);
});
