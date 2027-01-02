import { describe, expect, it } from 'vitest';

import { LABEL_GAP, lineOfWork, TOOK_GAP, WIDE, type Stop, type WorkPart, type WorkStep } from './line-of-work';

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

const ONE_STOP = COUPON.slice(0, 9);

describe('the form', () => {
  it('is none where nothing was done and nothing is asked', () => {
    expect(draw([], 900)).toEqual({ form: 'nothing' });
    expect(draw([], 0, 4)).toMatchObject({ form: 'words', shown: [{ is: 'waits' }] });
  });

  it.each<[string, readonly WorkStep[], number]>([
    ['the time of one step is not known', COUPON.with(3, step('look', 16, null)), 328],
    ['there is one stop', ONE_STOP, 328],
    ['nothing but reading was done, however much', Array.from({ length: 48 }, (_, at) => look(`${at}.ts`, at * 30, at * 30 + 2)), 1500],
    ['it took half a minute less a second', [tested(1, 5, check('failed')), tested(8, 20, check('passed'))], 29],
  ])('is words where %s', (_, steps, took) => {
    expect(draw(steps, took).form).toBe('words');
  });

  it('is a line from two stops or questions on, the one that waits among them', () => {
    expect([draw(COUPON, 328).form, draw(ONE_STOP, 170, 168).form, draw([allowed(1, 60, { stop: check('passed') })], 61).form]).toEqual(['line', 'line', 'line']);
  });
});

describe('in words', () => {
  const shownOf = (steps: readonly WorkStep[], options: { wide?: number; tookWidth?: number } = {}) => {
    const line = lineOfWork({ steps, took: 20, waits: null }, { widthOf, ...options });
    return line.form === 'words' ? line.shown.map(nameOf) : null;
  };

  it('tells what changed and what it came to, and what was read or run only where nothing else was done', () => {
    expect(shownOf(ONE_STOP)).toEqual(['edits', 'failed']);
    expect(shownOf([step('run', 1, 2), look('a.ts', 3, 4), step('run', 5, 6)])).toEqual(['looks', 'runs']);
  });

  it('leaves out what matters least where the line is too narrow, and never the last one', () => {
    expect([shownOf(ONE_STOP, { wide: 151 }), shownOf(ONE_STOP, { wide: 150 }), shownOf(ONE_STOP, { wide: 40 })]).toEqual([['edits', 'failed'], ['failed'], ['failed']]);
    expect(shownOf(ONE_STOP, { wide: 200, tookWidth: 40 }), 'how long it took has its room first').toEqual(['failed']);
  });
});

it('says in words what a short line has no room to name, and keeps the line where words have none either', () => {
  const coupon = [edit('a.ts', 5, 6), edit('b.ts', 8, 9), edit('c.ts', 11, 12), tested(13, 20, check('failed')), allowed(23, 36), tested(37, 43, check('passed', 24))];
  const line = draw(coupon, 46);
  expect(line.form === 'words' && line.shown.map(nameOf)).toEqual(['edits', 'failed', 'asked', 'passed']);
  const nine = Array.from({ length: 9 }, (_, at) => tested(at * 5, at * 5 + 4, check('failed')));
  expect(draw(nine, 46)).toMatchObject({ form: 'line', parts: { length: 9 } });
});

describe('what changed', () => {
  const editsOf = (steps: readonly WorkStep[]) => {
    const line = draw(steps, 328);
    return line.form === 'nothing' ? [] : line.parts.filter(({ is }) => is === 'edits');
  };

  it('is said once, at the first change, with the files of the whole turn', () => {
    expect(editsOf(COUPON)).toEqual([{ is: 'edits', at: 41, count: 6, files: ['rules.ts', 'total.ts', 'CartPage.tsx', 'CouponField.tsx', 'total.test.ts'] }]);
  });

  it('counts a change that was allowed, and none that was denied or failed', () => {
    const asked = (file: string, at: number, patch: Partial<WorkStep>) => step('edit', at, at + 20, { files: [file], ...patch });
    expect(editsOf([
      asked('a.ts', 1, { asked: { answer: 'allowed', what: 'change' } }),
      asked('b.ts', 40, { asked: { answer: 'denied', what: 'change' } }),
      asked('c.ts', 80, { stop: { is: 'failed', what: 'change', about: null } }),
    ])).toMatchObject([{ files: ['a.ts'] }]);
  });
});

describe('the line', () => {
  const twoIn = (took: number) => [tested(1, 5, check('failed')), tested(took / 2, took / 2 + 9, check('passed'))];

  it.each([[300, 600], [318, 636], [319, 478.5], [636, 636], [637, 477.75], [6480, 607.5]])('is as long as the largest step of its scale lets %i s be', (took, length) => {
    expect(lineFor(twoIn(took), took).length).toBe(length);
  });

  it('leaves room behind it for how long the turn took', () => {
    const line = lineOfWork({ steps: twoIn(318), took: 318, waits: null }, { widthOf, tookWidth: 70 });
    expect(line.form === 'line' && [line.length, line.endsAt + TOOK_GAP + 70 <= WIDE]).toEqual([477, true]);
  });

  it('says first what weighs most: the last check, what changed, the failures and the questions', () => {
    expect(lineFor(COUPON, 328).labels.map(({ part }) => nameOf(part))).toEqual(['passed', 'edits', 'failed', 'asked']);
  });

  it('draws every change alike and nothing that was only read or run', () => {
    const { marks } = lineFor([...COUPON, step('run', 310, 320)], 328);
    expect(marks.map(({ is }) => is)).toEqual([...Array(6).fill('edit'), 'stop', 'asked', 'stop']);
    expect(new Set(marks.flatMap(({ is, width }) => (is === 'edit' ? [width] : [])))).toEqual(new Set([4]));
  });

  it('draws no more than a minute of a question, however long the person was away', () => {
    const away = COUPON.map((each, at) => (at < 12 ? each : at === 12 ? { ...each, to: each.to! + 28_800 } : { ...each, at: each.at! + 28_800, to: each.to! + 28_800 }));
    expect(lineFor(away, 328 + 28_800).length).toBeCloseTo(336 * 1.5);
  });

  it('leaves the same absence out once where two questions stood side by side', () => {
    const both = [...COUPON.slice(0, 4), allowed(100, 1000), allowed(110, 1010), edit('a.ts', 1020, 1024)];
    const line = lineOfWork({ steps: both, took: 1030, waits: null }, { widthOf: () => 1 });
    const { length, marks } = line.form === 'line' ? line : { length: 0, marks: [] };
    expect(length).toBe((1030 - 850) * 2);
    expect(marks.every(({ left, width }) => left >= 0 && left + width <= length)).toBe(true);
  });

  it('draws the end of a command that was allowed and failed behind its question', () => {
    const { marks, labels } = lineFor([...COUPON.slice(0, 8), allowed(214, 266, { stop: check('failed', 1) })], 300);
    expect(marks.slice(-2).map(({ is, left, width }) => [is, left, width])).toEqual([['asked', 428, 86], ['stop', 516, 16]]);
    expect(labels.map(({ part }) => nameOf(part))).toEqual(['failed', 'edits', 'asked']);
  });

  it('ends at the question that waits, with room for its ring', () => {
    const { waitsAt, labels, length } = lineFor(COUPON.slice(0, 12), 210, 318);
    expect([length, waitsAt]).toEqual([477, 479]);
    expect(nameOf(labels[0]!.part)).toBe('waits');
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
        : step('run', now, now + lasts, { stop: chance() < 0.1 ? { is: 'failed', what: 'command', about: 'ls' } : null }),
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
