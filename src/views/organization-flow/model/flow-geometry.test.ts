import { describe, expect, it } from 'vitest';

import type { Basis, FlowArrow, FlowStep, OrganizationFlow, ProcessFlow } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import golden from '../../../../src-tauri/crates/organization-documents/tests/fixtures/organization-flow.json';
import {
  arrivalWay,
  boxesOverlap,
  distanceToBox,
  distanceToMark,
  FLOW,
  flowGeometry,
  walkSteps,
  type FlowGeometry,
  type FlowWords,
  type MeasureText,
} from './flow-geometry';

const GOLDEN = golden as unknown as OrganizationFlow;
const CLAIMS = GOLDEN.processes[0]!;

/** About the width the app's type sets: Latin at 7 px a character in a title, 6.4 in a label. */
const measure: MeasureText = (text, font) => Array.from(text).length * (font === 'title' ? 7 : 6.4);
const words: FlowWords = {
  pastDue: 'past due',
  due: (date) => `due ${date}`,
  decides: (who) => `decided by ${who}`,
  goal: (goal) => ({ name: goal.title, detail: goal.measures[0]?.latest != null ? `${goal.measures[0].latest} days · target ≤ ${goal.measures[0].target?.value ?? '–'} days` : null }),
};

const step = (slug: string, layer: number, row: string | null, bases: Basis[] = ['written'], extra: Partial<FlowStep> = {}): FlowStep => ({
  slug,
  title: slug.replace(/-/g, ' '),
  layer,
  doers: row ? [{ slug: row, title: row, bases }] : [],
  row,
  systems: [],
  takes: [],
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
  return { slug: 'p', title: 'P', steps, rows, arrows, gates: [], commitments: [], goals: [], count: { byBasis: [], differingClaims: [] }, ...extra };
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

const SHAPES: Array<[string, ProcessFlow]> = [
  ['the golden claims process', CLAIMS],
  ['the golden process with one account', GOLDEN.processes[1]!],
  ['a branch of three', BRANCH],
  ['a loop', LOOP],
];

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
      const gate = drawing.gates.find((entry) => entry.step === placed.from);
      expect(distanceToMark(placed.start, markOf(drawing, gate ? `${placed.from}#gate` : placed.from))).toBeCloseTo(FLOW.gap, 2);
      expect(distanceToMark(placed.end, markOf(drawing, placed.to))).toBeCloseTo(FLOW.gap, 2);
      expect(placed.head[0]).toEqual(placed.end);
    }
    for (const gate of drawing.gates) {
      expect(distanceToMark(gate.lead.start, markOf(drawing, gate.step))).toBeCloseTo(FLOW.gap, 2);
      expect(distanceToMark(gate.lead.end, markOf(drawing, `${gate.step}#gate`))).toBeCloseTo(FLOW.gap, 2);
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
        expect(least, `${placed.from} → ${placed.to} through ${entry.owner}`).toBeGreaterThan(0);
      }
    }
  });

  it.each(SHAPES)('gives every row of %s the least height or what its own words need, and stands each step on its own row', (_, flow) => {
    const drawing = flowGeometry(flow, measure, words);
    let top = 0;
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

  it.each(SHAPES)('sets every condition of %s whole, wrapped at the label width, and draws each arrow as one curve', (_, flow) => {
    const drawing = flowGeometry(flow, measure, words);
    for (const placed of drawing.arrows) {
      if (placed.label) {
        expect(placed.label.lines.join(' ')).toBe(placed.arrow.conditions[0]!.if);
        for (const line of placed.label.lines) if (line.includes(' ')) expect(measure(line, 'label')).toBeLessThanOrEqual(FLOW.labelWidth);
      }
      // One piece: a line or a single cubic, never a run of corners.
      expect(placed.d.startsWith('M')).toBe(true);
      expect(['straight', 'arc', 'curve', 'return']).toContain(placed.route);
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

  it('sets a goal above its step whole: its name, then its latest value and target', () => {
    const drawing = flowGeometry(CLAIMS, measure, words);
    const goal = drawing.steps.flatMap((placed) => placed.goals)[0]!;
    expect(goal.title).toBe('Faster policy checks');
    expect(goal.detail).toBe('3 days · target ≤ 1 days');
    expect(goal.box.bottom - goal.box.top).toBe(2 * FLOW.labelHeight);
  });

  it('draws the golden process in rows of the doers that hold a step, then not known yet, and two steps hollow', () => {
    const drawing = flowGeometry(CLAIMS, measure, words);
    // The team lead decides but holds no step: no row of its own.
    expect(drawing.rows.map((row) => row.slug)).toEqual(['organization/roles/intake-clerk', 'organization/roles/claims-handler', 'organization/roles/warehouse-desk', null]);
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
