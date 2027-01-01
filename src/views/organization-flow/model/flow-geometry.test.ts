import { describe, expect, it } from 'vitest';

import type { Basis, FlowArrow, FlowStep, OrganizationFlow, ProcessFlow } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import golden from '../../../../src-tauri/crates/organization-documents/tests/fixtures/organization-flow.json';
import {
  arrivalWay,
  distanceToBox,
  distanceToMark,
  FLOW,
  settleFlow,
  spreadFlow,
  walkSteps,
  wrapText,
  type ArrowPlace,
  type Box,
  type FlowGeometry,
  type FlowWords,
  type MeasureText,
} from './flow-geometry';

/** One process drawn for `room`, as the page draws it: `settleFlow` then `spreadFlow`. */
const flowGeometry = (flow: ProcessFlow, measure: MeasureText, words: FlowWords, room = 0): FlowGeometry =>
  spreadFlow(settleFlow(flow, measure, words), room);

const boxesOverlap = (a: Box, b: Box): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

const GOLDEN = golden as unknown as OrganizationFlow;
const CLAIMS = GOLDEN.processes[0]!;

/** About the width the app's type sets: Latin at 7 px a character in a title, 6.4 in a label. */
const measure: MeasureText = (text, font) => Array.from(text).length * (font === 'title' ? 7 : 6.4);
const words: FlowWords = {
  pastDue: 'past due',
  due: (date) => `due ${date}`,
  decides: (who) => `decided by ${who}`,
  orderNotStated: 'Order not stated',
  goal: (goal) => ({ name: goal.title, detail: goal.measures[0]?.latest != null ? `${goal.measures[0].latest} days · target ≤ ${goal.measures[0].target?.value ?? '–'} days` : null }),
};

const step = (slug: string, layer: number, row: string | null, bases: Basis[] = ['written'], extra: Partial<FlowStep> = {}): FlowStep => ({
  slug,
  title: slug.replace(/-/g, ' '),
  layer,
  doers: row ? [{ slug: row, title: row, bases }] : [],
  row,
  systems: [],
  number: layer + 1,
  takes: [],
  takesDiffer: false,
  bases,
  onlyWritten: false,
  noDoer: row === null,
  ...extra,
});

const arrow = (from: string, to: string, bases: Basis[] = ['written'], extra: Partial<FlowArrow> = {}): FlowArrow => ({
  from,
  to,
  bases,
  conditions: [],
  onlyWritten: false,
  onlySeenOrSaid: false,
  returns: false,
  skips: [],
  ...extra,
});

const process = (steps: FlowStep[], arrows: FlowArrow[], extra: Partial<ProcessFlow> = {}): ProcessFlow => {
  const rows: ProcessFlow['rows'] = [];
  for (const entry of steps) {
    const row = entry.row ? { slug: entry.row, title: entry.row } : null;
    if (!rows.some((held) => (held?.slug ?? null) === (row?.slug ?? null))) rows.push(row);
  }
  return { slug: 'p', title: 'P', steps, rows, arrows, gates: [], commitments: [], goals: [], count: { byBasis: [], steps: steps.length, ordered: steps.filter((entry) => entry.number !== null).length, differingClaims: [] }, ...extra };
};

/** A branch of three: one step whose cases go three ways, by two seats, each way with its condition, meeting again. */
const BRANCH = process(
  [
    step('take-the-call', 0, 'desk', ['written', 'seen']),
    step('send-a-form', 1, 'desk'),
    step('book-a-visit', 1, 'field', ['seen']),
    step('refer-it-on', 1, 'field', ['said']),
    step('close-the-case', 2, 'desk', ['written', 'seen'], { systems: [{ slug: 's/crm', title: 'Case tracker', bases: ['written'] }] }),
  ],
  [
    arrow('take-the-call', 'send-a-form', ['written'], { conditions: [{ basis: 'written', if: 'when the address is known' }] }),
    arrow('take-the-call', 'book-a-visit', ['seen'], { conditions: [{ basis: 'seen', if: 'when the damage is large' }] }),
    arrow('take-the-call', 'refer-it-on', ['said'], { conditions: [{ basis: 'said', if: 'when it is not ours' }] }),
    arrow('send-a-form', 'close-the-case'),
    arrow('book-a-visit', 'close-the-case', ['seen']),
    arrow('refer-it-on', 'close-the-case', ['said']),
  ],
);

/** A loop: a check that sends a case back two steps, in one row, and a skip over the middle step. */
const LOOP = process(
  [
    step('draft', 0, 'writer'),
    step('review', 1, 'writer'),
    step('fix', 2, 'writer', ['written'], { takes: [{ value: '2 days', bases: ['written'] }, { value: 'a week', bases: ['said'] }] }),
    step('publish', 3, 'writer'),
  ],
  [
    arrow('draft', 'review'),
    arrow('review', 'fix'),
    arrow('fix', 'publish'),
    arrow('fix', 'draft', ['written'], { returns: true, conditions: [{ basis: 'written', if: 'when the facts are wrong' }] }),
    arrow('draft', 'publish', ['seen'], { skips: ['review', 'fix'], conditions: [{ basis: 'seen', if: 'when it is urgent' }] }),
  ],
);

/** A step that needs two decisions on its way out, each with its own threshold and decider. */
const TWO_GATES = process(
  [step('take', 0, 'desk'), step('weigh', 1, 'desk'), step('send', 2, 'desk')],
  [arrow('take', 'weigh'), arrow('weigh', 'send', ['written'], { conditions: [{ basis: 'written', if: 'when both say yes' }] })],
  {
    gates: [
      { step: 'weigh', slug: 'd/limit', title: 'Within the limit', thresholds: [{ value: 'up to 500', bases: ['written'] }], thresholdsDiffer: false, decidedBy: [{ slug: 'r/lead', title: 'Lead', bases: ['written'] }], decidedByDiffers: false },
      { step: 'weigh', slug: 'd/fraud', title: 'Not a fraud case', thresholds: [], thresholdsDiffer: false, decidedBy: [{ slug: 'r/fraud', title: 'Fraud desk', bases: ['said'] }], decidedByDiffers: false },
    ],
  },
);

const when = (text: string): Partial<FlowArrow> => ({ conditions: [{ basis: 'written', if: text }] });

/** Two steps of one column that part their cases across each other: up, along and down, each way with its condition. */
const CROSSING = process(
  [
    step('sort', 0, 'front'), step('pack', 0, 'middle'),
    step('sign', 1, 'front'), step('ship', 1, 'middle'), step('store', 1, 'back'), step('scrap', 1, 'yard'),
  ],
  [
    arrow('sort', 'sign', ['written'], when('when it is a letter')), arrow('sort', 'store', ['written'], when('when nobody waits for it')), arrow('sort', 'scrap', ['written'], when('when it is broken')),
    arrow('pack', 'sign', ['written'], when('when the worth is high')), arrow('pack', 'ship', ['written'], when('when it is in stock')), arrow('pack', 'store', ['written'], when('when it is not in stock')), arrow('pack', 'scrap', ['written'], when('when it is past its date')),
  ],
);

const SHAPES: Array<[string, ProcessFlow]> = [
  ['the golden claims process', CLAIMS],
  ['the golden process with one account', GOLDEN.processes[1]!],
  ['a branch of three', BRANCH],
  ['a loop', LOOP],
  ['a step with two gates', TWO_GATES],
  ['two branches that cross', CROSSING],
];

/** The mark an arrow leaves: its step's last gate when it has any. */
const exitOf = (drawing: FlowGeometry, slug: string) => {
  const count = drawing.gates.filter((entry) => entry.step === slug).length;
  return count === 0 ? slug : `${slug}#gate${count === 1 ? '' : count - 1}`;
};

const markOf = (drawing: FlowGeometry, id: string) => drawing.marks.find((mark) => mark.id === id)!;

describe('flowGeometry', () => {
  it.each(SHAPES)('keeps every arrow of %s out of every mark but its own two ends', (_, flow) => {
    const drawing = flowGeometry(flow, measure, words);
    for (const placed of drawing.arrows) {
      for (const mark of drawing.marks) {
        // Its own two ends it leaves and enters at the gap and never comes closer; any other it passes wider.
        const least = Math.min(...placed.points.map((point) => distanceToMark(point, mark)));
        expect(least, `${placed.from} → ${placed.to} near ${mark.id}`).toBeGreaterThanOrEqual(FLOW.gap - 0.01);
      }
    }
  });

  it.each(SHAPES)('starts and ends every arrow of %s exactly the gap from its marks', (_, flow) => {
    const drawing = flowGeometry(flow, measure, words);
    for (const placed of drawing.arrows) {
      expect(distanceToMark(placed.start, markOf(drawing, exitOf(drawing, placed.from)))).toBeCloseTo(FLOW.gap, 2);
      expect(distanceToMark(placed.end, markOf(drawing, placed.to))).toBeCloseTo(FLOW.gap, 2);
      expect(placed.head[0]).toEqual(placed.end);
    }
    for (const gate of drawing.gates) {
      // Each gate's lead leaves the mark before it: the step, or the gate it follows.
      const order = drawing.gates.filter((entry) => entry.step === gate.step).indexOf(gate);
      const before = order === 0 ? gate.step : `${gate.step}#gate${order === 1 ? '' : order - 1}`;
      expect(distanceToMark(gate.lead.start, markOf(drawing, before))).toBeCloseTo(FLOW.gap, 2);
      expect(distanceToMark(gate.lead.end, markOf(drawing, `${gate.step}#gate${order === 0 ? '' : order}`))).toBeCloseTo(FLOW.gap, 2);
    }
  });

  it.each(SHAPES)('sets no word or label of %s over a mark, another word or label, or an arrow', (_, flow) => {
    const drawing = flowGeometry(flow, measure, words);
    const labels = drawing.arrows.flatMap((placed) => (placed.label ? [{ owner: `${placed.from}→${placed.to}`, box: placed.label.box, arrow: placed.index }] : []));
    const boxes = [...drawing.words.map((word) => ({ ...word, arrow: -1 })), ...labels];
    for (const [index, entry] of boxes.entries()) {
      for (const mark of drawing.marks) expect(distanceToMark({ x: Math.max(entry.box.left, Math.min(entry.box.right, mark.x)), y: Math.max(entry.box.top, Math.min(entry.box.bottom, mark.y)) }, mark), `${entry.owner} over ${mark.id}`).toBeGreaterThan(0);
      for (const other of boxes.slice(index + 1)) expect(boxesOverlap(entry.box, other.box), `${entry.owner} over ${other.owner}`).toBe(false);
      for (const placed of drawing.arrows) {
        if (placed.index === entry.arrow) continue;
        const least = Math.min(...placed.points.map((point) => distanceToBox(point, entry.box)));
        expect(least, `${placed.from} → ${placed.to} near ${entry.owner}`).toBeGreaterThanOrEqual(FLOW.clear - 0.01);
      }
    }
  });

  it.each(SHAPES)('gives every row of %s the least height or what its own words need, and stands each step on its own row', (_, flow) => {
    const drawing = flowGeometry(flow, measure, words);
    let top = drawing.rows[0]!.top;
    for (const row of drawing.rows) {
      expect(row.top).toBe(top);
      expect(row.height).toBeGreaterThanOrEqual(FLOW.rowMin);
      top += row.height;
      // A row grows only for its own steps: nothing of a step reaches past its row.
      for (const placed of drawing.steps.filter((entry) => drawing.rows[entry.row] === row)) {
        expect(placed.extent.top).toBeGreaterThanOrEqual(row.top);
        expect(placed.extent.bottom).toBeLessThanOrEqual(row.top + row.height);
      }
    }
    expect(drawing.height).toBe(top);
    for (const placed of drawing.steps) expect(placed.y).toBe(drawing.rows[placed.row]!.markY);
    // One text start line per column: every step of a column starts its words where its mark's left edge is.
    for (const placed of drawing.steps) {
      expect(placed.titleBox.left).toBe(placed.x - FLOW.radius);
      for (const chip of placed.chips.slice(0, 1)) expect(chip.box.left).toBe(placed.x - FLOW.radius);
      if (placed.takes) expect(placed.takes.box.left).toBe(placed.x - FLOW.radius);
    }
    for (const gate of drawing.gates) {
      const owner = drawing.steps.find((entry) => entry.slug === gate.step)!;
      for (const line of gate.lines) {
        expect(line.box.left).toBe(owner.x - FLOW.radius);
        expect(line.box.right).toBe(gate.lines[0]!.box.right);
      }
    }
  });

  it.each(SHAPES)('sets every condition of %s whole, wrapped at the label width', (_, flow) => {
    const drawing = flowGeometry(flow, measure, words);
    for (const placed of drawing.arrows) {
      if (!placed.label) continue;
      expect(placed.label.lines.join(' ')).toBe(placed.arrow.conditions[0]!.if);
      for (const line of placed.label.lines) if (line.includes(' ')) expect(measure(line, 'label')).toBeLessThanOrEqual(FLOW.labelWidth);
    }
  });

  it.each(SHAPES)('stands every condition of %s against its own arrow, nearer to it than to any other', (_, flow) => {
    const drawing = flowGeometry(flow, measure, words);
    for (const placed of drawing.arrows) {
      if (!placed.label) continue;
      const area = placed.label.box;
      const awayFrom = (other: ArrowPlace) => Math.min(...other.points.map((point) => distanceToBox(point, area)));
      expect(awayFrom(placed), `${placed.from} → ${placed.to}`).toBeLessThanOrEqual(10);
      for (const other of drawing.arrows) if (other !== placed) expect(awayFrom(other), `${placed.to}'s condition near ${placed.from} → ${other.to}`).toBeGreaterThan(awayFrom(placed));
    }
  });

  it.each(SHAPES)('draws each arrow of %s from its fixed shape: level lines, and bends only in a gap between columns', (_, flow) => {
    const drawing = flowGeometry(flow, measure, words, 1400);
    const kinds: Record<string, string[][]> = {
      straight: [['line'], ['cubic']],
      curve: [['line', 'cubic', 'line'], ['line', 'cubic', 'line', 'cubic', 'line']],
      arc: [['line', 'cubic', 'line', 'cubic', 'line']],
      return: [['line', 'cubic', 'line', 'cubic', 'line']],
    };
    const columns = new Map<number, { left: number; right: number }>();
    for (const placed of drawing.steps) {
      const held = columns.get(placed.column);
      columns.set(placed.column, { left: Math.min(held?.left ?? Infinity, placed.extent.left), right: Math.max(held?.right ?? -Infinity, placed.extent.right) });
    }
    for (const placed of drawing.arrows) {
      const name = `${placed.from} → ${placed.to}`;
      expect(kinds[placed.route], name).toContainEqual(placed.pieces.map((piece) => piece.kind));
      let from = placed.start;
      for (const piece of placed.pieces) {
        if (piece.kind === 'line') {
          expect(piece.to.y, `${name}: a line runs level`).toBeCloseTo(from.y, 6);
        } else if (placed.route !== 'straight') {
          // A bend stands wholly in one gap: no column's words share its span.
          const low = Math.min(from.x, piece.c1.x, piece.c2.x, piece.to.x);
          const high = Math.max(from.x, piece.c1.x, piece.c2.x, piece.to.x);
          for (const [column, span] of columns) expect(high <= span.left || low >= span.right, `${name} bends inside column ${column}`).toBe(true);
        }
        from = piece.to;
      }
      const last = placed.points[placed.points.length - 1]!;
      expect(Math.hypot(from.x - last.x, from.y - last.y)).toBeCloseTo(0, 6);
    }
  });

  it('keeps the golden process as close as its words allow in a short room, and spreads it over a wide one', () => {
    const compact = flowGeometry(CLAIMS, measure, words);
    const narrow = flowGeometry(CLAIMS, measure, words, compact.width - 100);
    expect(narrow.width).toBe(compact.width);
    const wide = flowGeometry(CLAIMS, measure, words, 1480);
    expect(wide.width).toBeGreaterThan(narrow.width);
    expect(wide.width).toBeLessThanOrEqual(1480 + FLOW.edge);
  });

  it('fits the golden process into the 1168 px pane a 1440 by 900 window gives it, every line under a step within its column', () => {
    const drawing = flowGeometry(CLAIMS, measure, words, 1168);
    expect(drawing.width).toBeLessThanOrEqual(1168);
    // The past-due commitment sets its due words on a line of their own, under its title.
    const commitment = drawing.steps.flatMap((placed) => placed.commitments)[0]!;
    expect(commitment.box.bottom - commitment.box.top).toBe((commitment.lines.length + 1) * FLOW.lineHeight);
    for (const placed of drawing.steps) {
      const right = Math.max(placed.titleBox.right, ...placed.chips.map((chip) => chip.box.right));
      // A commitment wraps at the step's own words, so it never widens the column past them.
      for (const entry of placed.commitments) expect(entry.box.right).toBeLessThanOrEqual(Math.max(right, placed.x - FLOW.radius + 120));
      expect(right - (placed.x - FLOW.radius)).toBeLessThanOrEqual(placed.extent.right - placed.extent.left);
    }
  });

  it('sets steps no then touches apart after the ordered ones, under a caption, never first', () => {
    const orders = process(
      [step('merge', 3, 'desk', ['written'], { number: null }), step('take', 0, 'desk'), step('pack', 1, 'floor'), step('ship', 2, 'desk')],
      [arrow('take', 'pack'), arrow('pack', 'ship')],
    );
    const drawing = flowGeometry(orders, measure, words);
    const xOf = (slug: string) => drawing.steps.find((placed) => placed.slug === slug)!.x;
    const lastOrdered = Math.max(xOf('take'), xOf('pack'), xOf('ship'));
    expect(xOf('merge')).toBeGreaterThan(lastOrdered);
    expect(drawing.unordered?.text).toBe('Order not stated');
    expect(drawing.unordered!.box.left).toBe(xOf('merge') - FLOW.radius);
    expect(drawing.unordered!.box.bottom).toBeLessThanOrEqual(drawing.rows[0]!.top);
    // Apart: wider than any gap between two ordered steps' words.
    const ship = drawing.steps.find((placed) => placed.slug === 'ship')!;
    expect(xOf('merge') - FLOW.radius - ship.extent.right).toBeGreaterThan(40);
    expect(flowGeometry(CLAIMS, measure, words).unordered).toBeNull();
  });

  it('sets a goal above its step whole: its name, then its latest value and target', () => {
    const drawing = flowGeometry(CLAIMS, measure, words);
    const goal = drawing.steps.flatMap((placed) => placed.goals)[0]!;
    expect(goal.title).toBe('Faster policy checks');
    expect(goal.detail).toBe('3 days · target ≤ 1 days');
    expect(goal.box.bottom - goal.box.top).toBe(2 * FLOW.labelHeight);
  });

  it('draws the golden process in rows of the doers that hold a step, not known yet only where no doer stands, and two steps hollow', () => {
    const drawing = flowGeometry(CLAIMS, measure, words);
    // The payment names no doer: it stands in the row of the process's one doer, the team lead.
    expect(drawing.rows.map((row) => row.slug)).toEqual(['organization/roles/intake-clerk', 'organization/roles/claims-handler', 'organization/roles/warehouse-desk', 'organization/roles/claims-team-lead']);
    expect(flowGeometry(GOLDEN.processes[1]!, measure, words).rows.map((row) => row.slug)).toEqual(['organization/roles/sales-clerk', null]);
    expect(drawing.steps.filter((placed) => placed.hollow).map((placed) => placed.slug)).toEqual(['organization/work/check-the-policy', 'organization/work/assess-the-amount']);
    // Left to right by layer.
    const xs = drawing.steps.map((placed) => placed.x);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
    // The return runs under its row; the rest leave the gate on the way out of its step.
    const back = drawing.arrows.find((placed) => placed.arrow.returns)!;
    const row = drawing.rows[drawing.steps.find((placed) => placed.slug === back.from)!.row]!;
    expect(Math.max(...back.points.map((point) => point.y))).toBeGreaterThan(row.markY + FLOW.radius + 60);
    const gate = drawing.gates[0]!;
    expect(gate.x).toBeGreaterThan(drawing.steps.find((placed) => placed.slug === gate.step)!.x);
    expect(back.start.x).toBeGreaterThan(gate.x);
  });

  it('puts two steps of one layer in one row side by side, and an arc over the steps a same-row arrow skips', () => {
    const sideBySide = process([step('a', 0, 'r'), step('b', 1, 'r'), step('c', 1, 'r'), step('d', 2, 'r')], [arrow('a', 'b'), arrow('a', 'c'), arrow('b', 'd'), arrow('c', 'd')]);
    const drawing = flowGeometry(sideBySide, measure, words);
    const [a, b, c] = drawing.steps;
    expect(b!.y).toBe(c!.y);
    expect(c!.x).toBeGreaterThan(b!.x);
    expect(b!.x).toBeGreaterThan(a!.x);
    const skip = flowGeometry(LOOP, measure, words).arrows.find((placed) => placed.from === 'draft' && placed.to === 'publish')!;
    expect(skip.route).toBe('arc');
    expect(Math.min(...skip.points.map((point) => point.y))).toBeLessThan(skip.start.y - FLOW.radius);
  });
});

/** Twelve px a Hangul syllable, 6.4 anything else: about the app's label type. */
const measureKorean: MeasureText = (text, font) => Array.from(text).reduce((sum, character) => sum + (/[\uac00-\ud7a3]/u.test(character) ? 12 : font === 'title' ? 7 : 6.4), 0);

/** Counts every call of `measure`. */
function counted(measure: MeasureText): { measure: MeasureText; calls: () => number } {
  let calls = 0;
  return { measure: (text, font) => { calls += 1; return measure(text, font); }, calls: () => calls };
}

/**
 * A process of `count` steps zigzagging over four rows, each step using a system, every arrow on
 * the way with a condition, a skip from every third step, and one return from the last step to
 * the second.
 */
function zigzag(count: number): ProcessFlow {
  const steps = Array.from({ length: count }, (_, index) => step(`s${index}`, index, `r${index % 4}`, ['written'], { systems: [{ slug: 's/sys', title: 'Claims system', bases: ['written'] }] }));
  const arrows = [
    ...steps.slice(1).map((_, index) => arrow(`s${index}`, `s${index + 1}`, ['written'], { conditions: [{ basis: 'written', if: `when case ${index} is open` }] })),
    ...steps.flatMap((_, index) => (index % 3 === 0 && index + 2 < count ? [arrow(`s${index}`, `s${index + 2}`, ['seen'], { skips: [`s${index + 1}`] })] : [])),
    arrow(`s${count - 1}`, 's1', ['written'], { returns: true, conditions: [{ basis: 'written', if: 'when a document is missing' }] }),
  ];
  return process(steps, arrows);
}

const LONG_ENGLISH = 'when the policy number is already on the form and the clerk sends it straight on';
const LONG_KOREAN = '증권 번호가 이미 접수 양식에 적혀 있고 접수 담당자가 그 건을 바로 다음 담당자에게 넘기며 고객이 서류를 더 낼 필요가 없을 때';

describe('settling a flow, counted', () => {
  it.each([['English', LONG_ENGLISH, measure], ['Korean', LONG_KOREAN, measureKorean]] as const)('wraps a long %s condition with a handful of measures a word', (_, text, base) => {
    expect(Array.from(text).length).toBeLessThanOrEqual(80);
    const count = text.split(' ').length;
    const wrap = counted(base);
    const lines = wrapText(text, FLOW.labelWidth, 'label', wrap.measure);
    expect(lines.join(' ')).toBe(text);
    // One greedy pass, the longest line, and at most four narrower passes: six measures a word.
    expect(wrap.calls()).toBeLessThanOrEqual(6 * count);
    const settle = counted(base);
    settleFlow(process([step('a', 0, 'r'), step('b', 1, 'r')], [arrow('a', 'b', ['written'], { conditions: [{ basis: 'written', if: text }] })]), settle.measure, words);
    // The condition's wrap, then the two steps' titles and the condition's lines once more.
    expect(settle.calls()).toBeLessThanOrEqual(6 * count + 2 * 8);
  });

  it('breaks a condition written without spaces between its characters, keeping it whole', () => {
    const text = '保険番号がすでに用紙にあり担当者がそのまま次へ送るとき';
    const lines = wrapText(text, 96, 'label', measureKorean);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join('')).toBe(text);
    for (const line of lines) expect(measureKorean(line, 'label')).toBeLessThanOrEqual(96);
  });

  it.each([5, 40, 120])('settles %i steps in work linear in steps and arrows, with nothing too near a mark or a word', (count) => {
    const flow = zigzag(count);
    const items = flow.steps.length + flow.arrows.length;
    const settle = counted(measure);
    const settled = settleFlow(flow, settle.measure, words);
    // About ten measures a step (title, chip, conditions) and sixty checks a step or arrow, at every size.
    expect(settle.calls()).toBeLessThanOrEqual(12 * items);
    expect(settled.work.checks).toBeLessThanOrEqual(80 * items);
    expect(settled.work.blocked).toBe(0);
  });

  it('spreads a settled flow over any room without measuring a word again', () => {
    const settle = counted(measure);
    const settled = settleFlow(CLAIMS, settle.measure, words);
    const settledCalls = settle.calls();
    const spreads = [0, settled.width, settled.width + 300, 4000].map((room) => spreadFlow(settled, room));
    expect(settle.calls()).toBe(settledCalls);
    // Everything moves with its column: each row, mark height and word stays; only x grows.
    for (const spread of spreads) {
      expect(spread.rows).toEqual(spreads[0]!.rows);
      expect(spread.steps.map((placed) => placed.y)).toEqual(spreads[0]!.steps.map((placed) => placed.y));
    }
    expect(spreads[3]!.width).toBeGreaterThan(spreads[0]!.width);
  });
});

describe('arrivalWay', () => {
  it('travels the seen path of the golden process from its first step to its last', () => {
    const way = arrivalWay(CLAIMS)!;
    expect(way.basis).toBe('seen');
    expect(way.steps).toEqual(['organization/work/register-the-claim', 'organization/work/inspect-the-photos', 'organization/work/pay-the-claim']);
    expect(way.arrows.map((index) => CLAIMS.arrows[index]!.bases)).toEqual([['seen'], ['seen']]);
  });

  it('travels the written path when nothing was seen, and leaves a return out', () => {
    const way = arrivalWay(process(LOOP.steps, LOOP.arrows.filter((entry) => !entry.bases.includes('seen'))))!;
    expect(way.basis).toBe('written');
    expect(way.steps).toEqual(['draft', 'review', 'fix', 'publish']);
  });
});

describe('walkSteps', () => {
  it('walks the order with right and left, and across rows with up and down to the nearest step', () => {
    const drawing = flowGeometry(CLAIMS, measure, words);
    expect(walkSteps(drawing.steps, 0, 'ArrowRight')).toBe(1);
    expect(walkSteps(drawing.steps, 0, 'ArrowLeft')).toBe(0);
    expect(walkSteps(drawing.steps, 4, 'ArrowRight')).toBe(4);
    // From the photos (third row) up to the claims handler's row, the nearer of its two steps.
    const up = walkSteps(drawing.steps, 2, 'ArrowUp');
    expect(drawing.steps[up]!.row).toBe(1);
    expect(walkSteps(drawing.steps, 0, 'ArrowUp')).toBe(0);
  });
});
