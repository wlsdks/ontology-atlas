import { describe, expect, it } from 'vitest';

import en from '../../../../../messages/en/firstRun.json';
import ja from '../../../../../messages/ja/firstRun.json';
import ko from '../../../../../messages/ko/firstRun.json';
import zh from '../../../../../messages/zh/firstRun.json';

import { DOOR_EXAMPLE_IDS, DOOR_EXAMPLES, doorExample, exampleScene, type DoorExample } from './door-examples';
import { labelBox, LIGHT_GLOW_PX, segmentBetween, segmentCrossesBox, type SceneBox, type ScenePicture } from './door-scene';
import { pickExample } from './example-choice';

const LOCALES: Record<string, { examples: Record<string, Record<string, string>> }> = { en, ja, ko, zh };
/** The 1040 x 720 window's stage, the 1512 x 900 one's, and a 2560 px one's. */
const BOXES = [[536, 468], [536, 512], [928, 692], [1976, 1232]] as const;

/** The motion tokens the stage runs on: `--motion-fast` (one step), `--motion-slow`, `--motion-expressive`. */
const STEP_MS = 120;
const SLOW_MS = 360;
const EXPRESSIVE_MS = 600;
/** A mark rises over three steps or travels over five; its name fades in at `labelAt` (two steps after it by default), over three. */
const RISE_STEPS = 3;
const TRAVEL_STEPS = 5;
const NAME_DELAY_STEPS = 2;
const NAME_FADE_STEPS = 3;
/** Every example is still within this of appearing. */
const SETTLE_BUDGET_MS = 3500;
/** Room every relation keeps from a name, but a structural one leaving the named mark itself. */
const NAME_CLEARANCE_PX = 6;
/** The examples whose data defines an order for the light to walk. */
const ORDERED = new Set(['sales-pipeline', 'fde-logistics']);

/** `cubic-bezier(x1, y1, x2, y2)` at time share `t`, by bisection on x. */
function bezier([x1, y1, x2, y2]: readonly [number, number, number, number], t: number): number {
  const at = (a: number, b: number, s: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
  let low = 0;
  let high = 1;
  for (let step = 0; step < 40; step += 1) {
    const mid = (low + high) / 2;
    if (at(x1, x2, mid) < t) low = mid;
    else high = mid;
  }
  return at(y1, y2, (low + high) / 2);
}
/** `--motion-ease-place` and `--motion-ease`. */
const EASE_PLACE = [0.34, 1.28, 0.64, 1] as const;
const EASE = [0.25, 0.1, 0.25, 1] as const;

/** When the last thing moves: the last mark, relation, name, light and trace. */
function restMs(picture: ScenePicture): number {
  const marks = picture.nodes.map((node) => (node.at + (node.travel ? TRAVEL_STEPS : RISE_STEPS)) * STEP_MS);
  const names = picture.nodes.filter((node) => node.label).map((node) => ((node.labelAt ?? node.at + NAME_DELAY_STEPS) + NAME_FADE_STEPS) * STEP_MS);
  const hops = picture.tour.length - 1;
  const walk = picture.pathAt === undefined || hops < 1 ? 0 : picture.pathAt * STEP_MS + hops * SLOW_MS + EXPRESSIVE_MS;
  return Math.max(picture.end * STEP_MS, ...marks, ...names, walk);
}

/** Every mark on screen at `ms` as its box, mid-flight included; and the light, where it is crossing. */
function marksAt(picture: ScenePicture, ms: number): { id: string; box: SceneBox }[] {
  const out: { id: string; box: SceneBox }[] = [];
  for (const node of picture.nodes) {
    const start = node.at * STEP_MS;
    if (ms < start) continue;
    const duration = (node.travel ? TRAVEL_STEPS : RISE_STEPS) * STEP_MS;
    const progress = ms >= start + duration ? 1 : bezier(EASE_PLACE, (ms - start) / duration);
    const x = node.x + node.fromX * (1 - progress);
    const y = node.y + node.fromY * (1 - progress);
    const size = 0.4 + 0.6 * progress;
    out.push({ id: node.id, box: { left: x - node.halfWidth * size, right: x + node.halfWidth * size, top: y - node.halfHeight * size, bottom: y + node.halfHeight * size } });
  }
  if (picture.pathAt !== undefined) {
    const byId = new Map(picture.nodes.map((node) => [node.id, node]));
    const glow = LIGHT_GLOW_PX * picture.scale;
    for (let index = 1; index < picture.tour.length; index += 1) {
      const start = picture.pathAt * STEP_MS + (index - 1) * SLOW_MS;
      if (ms < start || ms > start + SLOW_MS) continue;
      const hop = segmentBetween(byId.get(picture.tour[index - 1])!, byId.get(picture.tour[index])!);
      const run = hop.length * bezier(EASE, (ms - start) / SLOW_MS);
      const radians = (hop.angleDeg * Math.PI) / 180;
      const x = hop.x + Math.cos(radians) * run;
      const y = hop.y + Math.sin(radians) * run;
      out.push({ id: 'light', box: { left: x - glow, right: x + glow, top: y - glow, bottom: y + glow } });
    }
  }
  return out;
}

function overlap(one: SceneBox, other: SceneBox): boolean {
  return one.left < other.right && other.left < one.right && one.top < other.bottom && other.top < one.bottom;
}

function grown(box: SceneBox, byPx: number): SceneBox {
  return { left: box.left - byPx, right: box.right + byPx, top: box.top - byPx, bottom: box.bottom + byPx };
}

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
    it(`${example.id} rests within ${SETTLE_BUDGET_MS} ms of appearing`, () => {
      for (const box of BOXES) expect(restMs(scene(example, 'ko', box)), box.join(' x ')).toBeLessThanOrEqual(SETTLE_BUDGET_MS);
    });

    it(`${example.id} walks the light only along an order its data defines, setting out as the picture is whole`, () => {
      const picture = scene(example, 'ko', BOXES[0]);
      if (!ORDERED.has(example.id)) {
        expect(picture.tour).toEqual([]);
        expect(picture.pathAt).toBeUndefined();
        return;
      }
      expect(picture.tour.length).toBeGreaterThan(1);
      /* Every mark is in before the light sets out, and it sets out no later than the build ends: no hold. */
      for (const node of picture.nodes) expect(node.at, node.id).toBeLessThan(picture.pathAt!);
      expect(picture.pathAt!).toBeLessThanOrEqual(picture.end);
    });

    it(`${example.id} keeps every relation ${NAME_CLEARANCE_PX} px off every name but its own mark's branches`, () => {
      for (const locale of Object.keys(LOCALES)) {
        for (const box of BOXES) {
          const picture = scene(example, locale, box);
          const byId = new Map(picture.nodes.map((node) => [node.id, node]));
          for (const edge of picture.edges) {
            const segment = segmentBetween(byId.get(edge.from)!, byId.get(edge.to)!);
            const radians = (segment.angleDeg * Math.PI) / 180;
            for (const node of picture.nodes) {
              const name = labelBox(node);
              if (!name || (node.id === edge.from && edge.tier === 'tree')) continue;
              expect(segmentCrossesBox(segment.x, segment.y, Math.cos(radians), Math.sin(radians), segment.length, grown(name, NAME_CLEARANCE_PX)), `${edge.from}-${edge.to} by ${node.label} (${locale}, ${box.join(' x ')})`).toBe(false);
            }
          }
        }
      }
    });

    it(`${example.id} never moves a mark or the light under a name that is showing, sampled every 8 ms`, () => {
      for (const locale of Object.keys(LOCALES)) {
        for (const box of BOXES) {
          const picture = scene(example, locale, box);
          const names = picture.nodes.flatMap((node) => {
            const name = labelBox(node);
            return name ? [{ id: node.id, label: node.label, shows: (node.labelAt ?? node.at + NAME_DELAY_STEPS) * STEP_MS, box: name }] : [];
          });
          for (let ms = 0; ms <= restMs(picture); ms += 8) {
            const marks = marksAt(picture, ms);
            for (const name of names.filter((entry) => ms >= entry.shows)) {
              for (const mark of marks) expect(overlap(mark.box, name.box), `${mark.id} under ${name.label} at ${ms} ms (${locale}, ${box.join(' x ')})`).toBe(false);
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

  it('sets the pipeline\'s light out from its source, through every stage in order', () => {
    expect(scene(doorExample('sales-pipeline'), 'ko', BOXES[0]).tour).toEqual(['p', 'd0', 'd1', 'd2', 'd3']);
  });

  it('draws each hand-off under the light as it carries the work on', () => {
    const picture = scene(doorExample('fde-logistics'), 'ko', BOXES[0]);
    const handOffs = picture.edges.filter((edge) => /^d\d$/.test(edge.from) && /^d\d$/.test(edge.to));
    expect(handOffs.map((edge) => edge.from)).toEqual(picture.tour.slice(0, -1));
    handOffs.forEach((edge, index) => expect(edge.at * STEP_MS).toBeCloseTo(picture.pathAt! * STEP_MS + index * SLOW_MS));
  });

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
