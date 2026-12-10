import { describe, expect, it } from 'vitest';

import en from '../../../../../messages/en/firstRun.json';
import ja from '../../../../../messages/ja/firstRun.json';
import ko from '../../../../../messages/ko/firstRun.json';
import zh from '../../../../../messages/zh/firstRun.json';

import { DOOR_EXAMPLE_IDS, DOOR_EXAMPLES, doorExample, exampleScene, type DoorExample } from './door-examples';
import { labelBox, segmentBetween, segmentCrossesBox, type ScenePicture } from './door-scene';
import { pickExample } from './example-choice';

const LOCALES: Record<string, { examples: Record<string, Record<string, string>> }> = { en, ja, ko, zh };
/** The 1040 x 720 window's stage, the 1512 x 900 one's, and a 2560 px one's. */
const BOXES = [[536, 468], [536, 512], [928, 692], [1976, 1232]] as const;

/** `--motion-fast`, and the light's walk: `--stage-period` (three `--motion-expressive`) plus a sixth of it per further hop. */
const STEP_MS = 120;
const WALK_MS = 1800;
const HOP_MS = WALK_MS / 6;
const SETTLE_BUDGET_MS = 4000;

function scene(example: DoorExample, locale: string, [width, height]: readonly [number, number]): ScenePicture {
  const names = LOCALES[locale].examples[example.id];
  return exampleScene(example, { project: names.project, domains: example.domainKeys.map((key) => names[key]) }, width, height);
}

function arrival(picture: ScenePicture, id: string): number {
  return picture.nodes.find((node) => node.id === id)!.at;
}

describe('the door examples', () => {
  it('names every domain of every example in every locale', () => {
    for (const example of DOOR_EXAMPLES) {
      for (const [locale, messages] of Object.entries(LOCALES)) {
        const names = messages.examples[example.id];
        expect(names?.project, `${example.id} ${locale}`).toBeTruthy();
        for (const key of example.domainKeys) expect(names[key], `${example.id}.${key} ${locale}`).toBeTruthy();
      }
    }
  });

  for (const example of DOOR_EXAMPLES) {
    it(`${example.id} rests within ${SETTLE_BUDGET_MS} ms: its build, then one walk of the light`, () => {
      const picture = scene(example, 'ko', BOXES[0]);
      const hops = picture.tour.length - 1;
      expect(hops).toBeLessThanOrEqual(3);
      expect(picture.end * STEP_MS + (hops - 1) * HOP_MS + WALK_MS).toBeLessThanOrEqual(SETTLE_BUDGET_MS);
    });

    it(`${example.id} runs no relation under another concept's name`, () => {
      for (const locale of Object.keys(LOCALES)) {
        for (const box of BOXES) {
          const picture = scene(example, locale, box);
          const byId = new Map(picture.nodes.map((node) => [node.id, node]));
          for (const edge of picture.edges) {
            const segment = segmentBetween(byId.get(edge.from)!, byId.get(edge.to)!);
            const radians = (segment.angleDeg * Math.PI) / 180;
            for (const node of picture.nodes) {
              const name = labelBox(node);
              if (!name || node.id === edge.from || node.id === edge.to) continue;
              expect(segmentCrossesBox(segment.x, segment.y, Math.cos(radians), Math.sin(radians), segment.length, name), `${edge.from}-${edge.to} under ${node.label} (${locale}, ${box.join(' x ')})`).toBe(false);
            }
          }
        }
      }
    });

    it(`${example.id} fills the pane with even margins`, () => {
      for (const [width, height] of BOXES) {
        const picture = scene(example, 'en', [width, height]);
        const boxes = picture.nodes.map((node) => labelBox(node) ?? { left: node.x, right: node.x, top: node.y, bottom: node.y });
        const left = Math.min(...picture.nodes.map((node) => node.x - node.halfWidth), ...boxes.map((box) => box.left));
        const right = Math.max(...picture.nodes.map((node) => node.x + node.halfWidth), ...boxes.map((box) => box.right));
        const top = Math.min(...picture.nodes.map((node) => node.y - node.halfHeight), ...boxes.map((box) => box.top));
        const bottom = Math.max(...picture.nodes.map((node) => node.y + node.halfHeight), ...boxes.map((box) => box.bottom));
        expect(Math.abs(left - (width - right)), `${width} x ${height} sides`).toBeLessThan(1);
        expect(Math.abs(top - (height - bottom)), `${width} x ${height} top and bottom`).toBeLessThan(1);
        expect(Math.max((right - left) / width, (bottom - top) / height), `${width} x ${height} fill`).toBeGreaterThan(0.9);
      }
    });
  }

  it('slides each pipeline stage out of the one before it', () => {
    const picture = scene(doorExample('sales-pipeline'), 'ko', BOXES[0]);
    const stages = ['p', 'd0', 'd1', 'd2', 'd3'].map((id) => picture.nodes.find((node) => node.id === id)!);
    for (let index = 1; index < stages.length; index += 1) {
      expect(stages[index].at).toBeGreaterThan(stages[index - 1].at);
      expect(stages[index].x + stages[index].fromX).toBeCloseTo(stages[index - 1].x);
    }
  });

  it('drifts every island in before the organization lands, and draws the hand-offs last', () => {
    const picture = scene(doorExample('fde-logistics'), 'ko', BOXES[0]);
    const organization = arrival(picture, 'p');
    for (const node of picture.nodes.filter((mark) => mark.id !== 'p')) {
      expect(node.travel, node.id).toBe(true);
      expect(node.at, node.id).toBeLessThan(organization);
    }
    const handOffs = picture.edges.filter((edge) => /^d\d$/.test(edge.from) && /^d\d$/.test(edge.to));
    expect(handOffs.length).toBe(3);
    for (const edge of picture.edges.filter((other) => !handOffs.includes(other))) expect(Math.min(...handOffs.map((handOff) => handOff.at))).toBeGreaterThan(edge.at);
  });

  it('grows the tree depth first: every branch is whole before the next begins', () => {
    const picture = scene(doorExample('admin-console'), 'ko', BOXES[0]);
    const branchOf = (id: string) => id.match(/^d\d+/)?.[0] ?? null;
    const branches = ['d0', 'd1', 'd2'];
    for (let index = 1; index < branches.length; index += 1) {
      const lastOfPrevious = Math.max(...picture.nodes.filter((node) => branchOf(node.id) === branches[index - 1]).map((node) => node.at));
      expect(arrival(picture, branches[index])).toBeGreaterThan(lastOfPrevious);
    }
  });

  it('blooms the satellites round the hub in angle order', () => {
    const picture = scene(doorExample('match-server'), 'ko', BOXES[2]);
    const hub = picture.nodes.find((node) => node.hub)!;
    const clockwiseFromTop = (x: number, y: number) => ((Math.atan2(y - hub.y, x - hub.x) * 180) / Math.PI + 90 + 360) % 360;
    const capabilities = picture.nodes.filter((node) => node.shape === 'capability').sort((one, other) => clockwiseFromTop(one.x, one.y) - clockwiseFromTop(other.x, other.y));
    for (let index = 1; index < capabilities.length; index += 1) expect(capabilities[index].at).toBeGreaterThan(capabilities[index - 1].at);
  });

  it('grows the two centres at once and draws the relations between them last', () => {
    const picture = scene(doorExample('shop-logistics'), 'ko', BOXES[0]);
    expect(arrival(picture, 'd0')).toBe(arrival(picture, 'd1'));
    const across = picture.edges.filter((edge) => edge.from.startsWith('d0') && edge.to.startsWith('d1'));
    expect(across.length).toBeGreaterThan(0);
    const lastMark = Math.max(...picture.nodes.map((node) => node.at));
    for (const edge of across) expect(edge.at).toBeGreaterThan(lastMark);
  });
});

describe('the launch pick', () => {
  it('never shows the same example twice in a row', () => {
    let previous: string | null = null;
    let seed = 7;
    const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    for (let launch = 0; launch < 1000; launch += 1) {
      const next = pickExample(previous, random);
      expect(next).not.toBe(previous);
      previous = next;
    }
  });

  it('reaches every example and picks the same for the same draw', () => {
    const reached = new Set(Array.from({ length: 20 }, (_, index) => pickExample(null, () => index / 20)));
    expect([...reached].sort()).toEqual([...DOOR_EXAMPLE_IDS].sort());
    expect(pickExample('admin-console', () => 0.5)).toBe(pickExample('admin-console', () => 0.5));
    expect(pickExample('unknown', () => 0.999999)).toBe(DOOR_EXAMPLE_IDS[DOOR_EXAMPLE_IDS.length - 1]);
  });
});
