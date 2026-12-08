import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import type { Automation, AutomationBlock, AutomationLine, BlockId, Exit, LayoutOrder, ListedAutomation } from '@/shared/lib/automations/automation-listing';

import {
  blockWidthToFit, layoutChain, metricsAtTextScale, NARROWEST_WORDED_BLOCK_WIDTH, SHAPES_CHAIN, WORDED_CHAIN,
  type ChainGeometry, type Point,
} from './chain-layout';

const GOLDEN = path.resolve(import.meta.dirname, '../../../../../src-tauri/crates/automation-flow/tests/fixtures/golden');
const READY_MADE = ['after-a-meeting', 'weekly-note', 'promise-follow-up', 'scope-answer-no', 'product-team-note', 'handover'];

type Judged = Extract<ListedAutomation['answer'], { state: 'judged' }>;
const golden = (name: string) => JSON.parse(readFileSync(path.join(GOLDEN, `${name}.json`), 'utf8')) as Judged;

const LARGE = WORDED_CHAIN;
const SMALL = SHAPES_CHAIN;
/** The text sizes the app offers, as multiples of the default. */
const TEXT_SCALES = [1, 1.125, 1.25];

interface Segment {
  a: Point;
  b: Point;
}

const segmentsOf = (points: Point[]): Segment[] => points.slice(1).map((b, index) => ({ a: points[index]!, b }));

/** Whether an upright or level segment enters the open inside of a rectangle. */
function entersInside(segment: Segment, box: { x: number; y: number; width: number; height: number }): boolean {
  const [left, right] = [Math.min(segment.a.x, segment.b.x), Math.max(segment.a.x, segment.b.x)];
  const [top, bottom] = [Math.min(segment.a.y, segment.b.y), Math.max(segment.a.y, segment.b.y)];
  return left < box.x + box.width && right > box.x && top < box.y + box.height && bottom > box.y;
}

/** The length two collinear segments share. */
function sharedLength(one: Segment, other: Segment): number {
  const level = (segment: Segment) => segment.a.y === segment.b.y;
  if (level(one) !== level(other)) return 0;
  if (level(one) ? one.a.y !== other.a.y : one.a.x !== other.a.x) return 0;
  const span = (segment: Segment) => (level(segment) ? [segment.a.x, segment.b.x] : [segment.a.y, segment.b.y]).sort((p, q) => p - q) as [number, number];
  const [p, q] = [span(one), span(other)];
  return Math.max(0, Math.min(p[1], q[1]) - Math.max(p[0], q[0]));
}

/** Every rule a drawn chain keeps; each failure names the line and what it broke. */
function brokenRules(geometry: ChainGeometry): string[] {
  const broken: string[] = [];
  const blocks = new Map(geometry.blocks.map((block) => [block.id, block]));
  for (const [index, one] of geometry.blocks.entries()) {
    for (const other of geometry.blocks.slice(index + 1)) {
      if (entersInside({ a: { x: other.x, y: other.y }, b: { x: other.x + other.width, y: other.y } }, one)
        || (one.column === other.column && one.row === other.row)) broken.push(`${one.id} overlaps ${other.id}`);
    }
  }
  for (const line of geometry.lines) {
    const name = `${line.from}.${line.exit}>${line.to}`;
    const source = blocks.get(line.from)!;
    const target = blocks.get(line.to)!;
    const first = line.points[0]!;
    const last = line.points.at(-1)!;
    if (first.x !== source.x + source.width || first.y <= source.y || first.y >= source.y + source.height) broken.push(`${name} does not leave its source's right edge`);
    if (last.x !== target.x || last.y <= target.y || last.y >= target.y + target.height) broken.push(`${name} does not enter its target's left edge`);
    for (const segment of segmentsOf(line.points)) {
      if (segment.a.x !== segment.b.x && segment.a.y !== segment.b.y) broken.push(`${name} has a slanted run`);
      for (const block of geometry.blocks) if (entersInside(segment, block)) broken.push(`${name} passes through ${block.id}`);
      if (segment.a.x < 0 || segment.b.x > geometry.width || Math.min(segment.a.y, segment.b.y) < 0 || Math.max(segment.a.y, segment.b.y) > geometry.height) broken.push(`${name} leaves the drawing`);
    }
  }
  // Two lines share a run only when they leave one exit or enter one block: otherwise a run would
  // join blocks that no line joins.
  for (const [index, one] of geometry.lines.entries()) {
    for (const other of geometry.lines.slice(index + 1)) {
      if ((one.from === other.from && one.exit === other.exit) || one.to === other.to) continue;
      for (const mine of segmentsOf(one.points)) {
        for (const theirs of segmentsOf(other.points)) {
          if (sharedLength(mine, theirs) > 0) broken.push(`${one.from}>${one.to} shares a run with ${other.from}>${other.to}`);
        }
      }
    }
  }
  return broken;
}

/** Twenty blocks, three branches and one For each, with lines that skip columns and lines that cross. */
function twentyBlockChain(): { automation: Automation; layout: LayoutOrder } {
  const kinds: Record<BlockId, AutomationBlock['step']['kind']> = {
    start: 'start', minutes: 'read', record: 'read', notes: 'read', extract: 'aiStep', differs: 'branch',
    sort: 'aiStep', today: 'make', many: 'branch', each: 'forEach', brief: 'aiStep', page: 'make',
    summary: 'make', check: 'aiStep', late: 'branch', ask: 'askMe', post: 'connect', flag: 'make',
    digest: 'aiStep', file: 'make',
  };
  const written = [
    'start>minutes', 'start>record', 'start>notes', 'minutes>extract', 'record>extract', 'extract>differs',
    'differs.yes>sort', 'differs.no>today', 'sort>many', 'many.yes>each', 'each.body>brief', 'brief>page',
    'each.after>summary', 'many.no>check', 'check>late', 'late.yes>ask', 'ask>post', 'late.no>flag',
    'extract>digest', 'digest>file', 'notes>late', 'record>check',
  ];
  const lines: AutomationLine[] = written.map((text) => {
    const [from, to] = text.split('>') as [string, string];
    const [id, exit = 'next'] = from.split('.') as [string, Exit?];
    return { from: id, exit, to };
  });
  const blocks = Object.entries(kinds).map(([id, kind]) => ({ id, step: { kind } }) as unknown as AutomationBlock);
  return { automation: { title: 'Twenty', notes: '', blocks, lines }, layout: { layers: layersOf(blocks, lines, [['page', 'summary']]) } };
}

/** A chain of `length` blocks in a row, every third one also joined to the block three further on. */
function longChain(length: number): { automation: Automation; layout: LayoutOrder } {
  const ids = Array.from({ length }, (_, index) => `block${index}`);
  const blocks = ids.map((id, index) => ({ id, step: { kind: index === 0 ? 'start' : 'aiStep' } }) as unknown as AutomationBlock);
  const lines: AutomationLine[] = [];
  for (let index = 0; index + 1 < length; index += 1) {
    lines.push({ from: ids[index]!, exit: 'next', to: ids[index + 1]! });
    if (index % 3 === 0 && index + 3 < length) lines.push({ from: ids[index]!, exit: 'next', to: ids[index + 3]! });
  }
  return { automation: { title: 'Long', notes: '', blocks, lines }, layout: { layers: ids.map((id) => [id]) } };
}

/** `value` with every property read of it, and of the arrays and objects inside it, counted. */
function countingReads<T extends object>(value: T, counter: { count: number }): T {
  return new Proxy(value, {
    get(target, key, receiver) {
      counter.count += 1;
      const held = Reflect.get(target, key, receiver) as unknown;
      return typeof held === 'object' && held !== null ? countingReads(held, counter) : held;
    },
  });
}

/** Layers by the longest path, as the crate lays them out; `waits` holds a block right of another. */
function layersOf(blocks: AutomationBlock[], lines: AutomationLine[], waits: Array<[BlockId, BlockId]>): BlockId[][] {
  const layer = new Map(blocks.map((block) => [block.id, 0]));
  for (let pass = 0; pass < blocks.length; pass += 1) {
    for (const { from, to } of [...lines, ...waits.map(([from, to]) => ({ from, to }))]) {
      layer.set(to, Math.max(layer.get(to)!, layer.get(from)! + 1));
    }
  }
  const layers: BlockId[][] = [];
  for (const block of blocks) (layers[layer.get(block.id)!] ??= []).push(block.id);
  return layers;
}

describe('layoutChain', () => {
  it.each(READY_MADE)('lays %s out with no line through a block, at both sizes', (name) => {
    const { automation, layout } = golden(name);
    for (const metrics of [LARGE, SMALL].flatMap((size) => TEXT_SCALES.map((scale) => metricsAtTextScale(size, scale)))) {
      const geometry = layoutChain(automation, layout, metrics);
      expect(geometry.blocks).toHaveLength(automation.blocks.length);
      expect(geometry.lines).toHaveLength(automation.lines.length);
      expect(brokenRules(geometry)).toEqual([]);
    }
  });

  it('lays a twenty-block chain with three branches and a For each out with no line through a block', () => {
    const { automation, layout } = twentyBlockChain();
    expect(automation.blocks).toHaveLength(20);
    expect(automation.blocks.filter((block) => block.step.kind === 'branch')).toHaveLength(3);
    const geometry = layoutChain(automation, layout, LARGE);
    // The lines skip columns and cross rows, so the gutters are in use.
    expect(geometry.lines.some((line) => line.points.length > 4)).toBe(true);
    expect(brokenRules(geometry)).toEqual([]);
  });

  it('narrows the blocks of a chain wider than its frame until it fits, and keeps every rule', () => {
    const { automation, layout } = golden('after-a-meeting');
    const drawn = layoutChain(automation, layout, LARGE);
    const frameWidth = drawn.width - 120;
    const blockWidth = blockWidthToFit(drawn.width, drawn.columns, LARGE.blockWidth, frameWidth, NARROWEST_WORDED_BLOCK_WIDTH);
    expect(blockWidth).toBeLessThan(LARGE.blockWidth);
    const fitted = layoutChain(automation, layout, { ...LARGE, blockWidth });
    expect(fitted.width).toBeLessThanOrEqual(frameWidth);
    expect(fitted.width).toBeGreaterThan(frameWidth - drawn.columns);
    expect(brokenRules(fitted)).toEqual([]);
  });

  it('stops narrowing at the narrowest worded block, and leaves a chain that fits alone', () => {
    const { automation, layout } = golden('after-a-meeting');
    const drawn = layoutChain(automation, layout, LARGE);
    expect(blockWidthToFit(drawn.width, drawn.columns, LARGE.blockWidth, 200, NARROWEST_WORDED_BLOCK_WIDTH)).toBe(NARROWEST_WORDED_BLOCK_WIDTH);
    expect(blockWidthToFit(drawn.width, drawn.columns, LARGE.blockWidth, drawn.width, NARROWEST_WORDED_BLOCK_WIDTH)).toBe(LARGE.blockWidth);
  });

  it('does work in proportion to the blocks and lines: ten times the chain reads its input ten times, not a hundred', () => {
    const reads = (length: number) => {
      const counter = { count: 0 };
      const { automation, layout } = longChain(length);
      layoutChain(countingReads(automation, counter), countingReads(layout, counter), LARGE);
      return counter.count / (automation.blocks.length + automation.lines.length);
    };
    const perPartOfTwenty = reads(20);
    expect(perPartOfTwenty).toBeGreaterThan(0);
    expect(reads(200)).toBeLessThanOrEqual(perPartOfTwenty * 1.25);
  });

  it('draws a line between two blocks of one row as one straight run', () => {
    const { automation, layout } = golden('promise-follow-up');
    const geometry = layoutChain(automation, layout, LARGE);
    for (const line of geometry.lines) expect(line.points).toHaveLength(2);
  });

  it('gives a branch its yes above its no', () => {
    const { automation, layout } = golden('after-a-meeting');
    const geometry = layoutChain(automation, layout, LARGE);
    const yes = geometry.lines.find((line) => line.exit === 'yes')!;
    const no = geometry.lines.find((line) => line.exit === 'no')!;
    expect(yes.points[0]!.y).toBeLessThan(no.points[0]!.y);
  });
});
