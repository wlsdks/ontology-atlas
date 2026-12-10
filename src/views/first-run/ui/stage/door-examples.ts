import { boxesOverlap, half, labelBox, markScale, relationAt, RELATION_DRAW_STEPS, type LabelSide, type SceneBox, type SceneEdge, type SceneEdgeTier, type SceneNode, type ScenePicture, type SceneShape } from './door-scene';
import { frameDrawing, type AxisExtent } from './example-camera';

/**
 * The door's first-run examples: each a small project of its own shape, drawn in its own units and
 * grown in the order its shape reads. Adding one is one entry in `DOOR_EXAMPLES` and its names under
 * `firstRun.examples.<id>` in every locale. Time is in steps of `--motion-fast`.
 */

export const DOOR_EXAMPLE_IDS = ['sales-pipeline', 'fde-logistics', 'admin-console', 'match-server', 'shop-logistics'] as const;
export type DoorExampleId = (typeof DOOR_EXAMPLE_IDS)[number];

export interface ExampleNames {
  project: string;
  domains: readonly string[];
}

type Point = readonly [number, number];

interface DraftMark {
  id: string;
  shape: SceneShape;
  u: number;
  v: number;
  at: number;
  label: string | null;
  hub: boolean;
  labelSide: LabelSide;
  /** Where it arrives from, in the drawing's units; null rises in place. */
  from: Point | null;
  travel: boolean;
}

interface DraftRelation {
  from: string;
  to: string;
  tier: SceneEdgeTier;
  /** Null draws it once both ends are in place. */
  at: number | null;
}

export interface ExampleDraft {
  marks: DraftMark[];
  relations: DraftRelation[];
  /**
   * The ids the light walks, only where the data defines an order (a pipeline's stages, a hand-off
   * chain); empty, the picture rests once it has grown.
   */
  tour: string[];
  /** The step the light sets out on; null sets it out as the picture is whole. */
  walkAt: number | null;
}

export interface DoorExample {
  id: DoorExampleId;
  /** Its domains' message keys under `firstRun.examples.<id>`, in the order `draw` names them. */
  domainKeys: readonly string[];
  /** How far the camera may stretch the drawing from its own proportions to fill the pane. */
  stretch: number;
  draw: (names: ExampleNames) => ExampleDraft;
}

interface MarkOptions {
  label?: string;
  hub?: boolean;
  labelSide?: LabelSide;
  /** A mark id or a point it arrives from. */
  from?: string | Point;
  travel?: boolean;
}

/** A drawing in progress: marks by id, so a later mark can arrive from an earlier one. */
function startDraft() {
  const marks = new Map<string, DraftMark>();
  const relations: DraftRelation[] = [];
  const mark = (id: string, shape: SceneShape, [u, v]: Point, at: number, options: MarkOptions = {}): DraftMark => {
    const source = typeof options.from === 'string' ? marks.get(options.from)! : null;
    const entry: DraftMark = {
      id, shape, u, v, at,
      label: options.label ?? null,
      hub: options.hub === true,
      labelSide: options.labelSide ?? 'below',
      from: source ? [source.u, source.v] : ((options.from as Point | undefined) ?? null),
      travel: options.travel === true,
    };
    marks.set(id, entry);
    return entry;
  };
  const link = (from: string, to: string, tier: SceneEdgeTier = marks.get(from)!.hub ? 'main' : 'tree', at: number | null = null) => {
    relations.push({ from, to, tier, at });
  };
  const done = (tour: string[] = [], walkAt: number | null = null): ExampleDraft => ({ marks: [...marks.values()], relations, tour, walkAt });
  return { mark, link, done };
}

const DEGREE = Math.PI / 180;

function polar([u, v]: Point, radius: number, degrees: number): Point {
  return [u + Math.cos(degrees * DEGREE) * radius, v + Math.sin(degrees * DEGREE) * radius];
}

/**
 * A pipeline read left to right: the source, then each stage sliding out of the one before it,
 * its steps stacking upward out of it and their parts beside them. Once whole, the light leaves the
 * source and passes through the stages in order, as the data does.
 */
function salesPipeline(names: ExampleNames): ExampleDraft {
  const { mark, link, done } = startDraft();
  const steps = [[2, 1], [1, 2, 1], [2], [1, 2]];
  mark('p', 'project', [0, 0], 0, { label: names.project, hub: true });
  let previous = 'p';
  steps.forEach((capabilities, index) => {
    const id = `d${index}`;
    const stage = mark(id, 'domain', [115 * (index + 1), 0], 0.8 + 1.1 * index, { label: names.domains[index], from: previous, travel: true });
    link(previous, id);
    let below = id;
    capabilities.forEach((elements, level) => {
      const capability = mark(`${id}c${level}`, 'capability', [stage.u, -70 - 62 * level], stage.at + 3 + 0.5 * level, { from: below });
      link(below, capability.id);
      below = capability.id;
      for (let element = 0; element < elements; element += 1) {
        mark(`${capability.id}e${element}`, 'element', [stage.u + 32, capability.v + (element - (elements - 1) / 2) * 22], capability.at + 0.7 + 0.25 * element, { from: capability.id });
        link(capability.id, `${capability.id}e${element}`);
      }
    });
    previous = id;
  });
  return done(['p', 'd0', 'd1', 'd2', 'd3']);
}

/**
 * Four teams as islands that drift in from outside, in the order work passes through them; then the
 * organization's mark lands among them and the light carries the work from team to team, each
 * hand-off drawing under it.
 */
/** The first hand-off, once the organization's faint relations are on their way. */
const HAND_OFF_AT = 7.6;

function fdeLogistics(names: ExampleNames): ExampleDraft {
  const { mark, link, done } = startDraft();
  /*
   * The organization's relation reaches an upper team from below and a hand-off leaves the second
   * team downward, so the upper teams' names stand outside, their capabilities fanning upward.
   */
  const islands: { place: Point; capabilities: { angle: number; elements: number }[]; side?: LabelSide }[] = [
    { place: [-190, -130], capabilities: [{ angle: -135, elements: 2 }, { angle: -95, elements: 1 }], side: 'left' },
    { place: [190, -130], capabilities: [{ angle: -125, elements: 1 }, { angle: -85, elements: 2 }, { angle: -45, elements: 1 }], side: 'right' },
    { place: [190, 130], capabilities: [{ angle: -50, elements: 2 }, { angle: 4, elements: 2 }] },
    { place: [-190, 130], capabilities: [{ angle: -165, elements: 1 }, { angle: -110, elements: 1 }] },
  ];
  islands.forEach(({ place, capabilities, side }, index) => {
    const id = `d${index}`;
    const reach = Math.hypot(place[0], place[1]);
    const drift: Point = [(place[0] / reach) * 130, (place[1] / reach) * 130];
    const away = ([u, v]: Point): Point => [u + drift[0], v + drift[1]];
    const at = 0.7 * index;
    mark(id, 'domain', place, at, { label: names.domains[index], labelSide: side, from: away(place), travel: true });
    capabilities.forEach(({ angle, elements }, order) => {
      const capabilityPlace = polar(place, 48, angle);
      const capability = mark(`${id}c${order}`, 'capability', capabilityPlace, at + 0.1 * (order + 1), { from: away(capabilityPlace), travel: true });
      link(id, capability.id);
      for (let element = 0; element < elements; element += 1) {
        const elementPlace = polar(place, 84, angle + (element - (elements - 1) / 2) * 18);
        mark(`${capability.id}e${element}`, 'element', elementPlace, capability.at + 0.1 * (element + 1), { from: away(elementPlace), travel: true });
        link(capability.id, `${capability.id}e${element}`);
      }
    });
  });
  mark('p', 'project', [0, 0], 5.2, { label: names.project, hub: true, labelSide: 'left' });
  /* The organization only holds the teams, so its lines stay faint; the hand-offs carry the story. */
  islands.forEach((_, index) => link('p', `d${index}`, 'relation', 5.6 + 0.3 * index));
  for (let index = 1; index < islands.length; index += 1) link(`d${index - 1}`, `d${index}`, 'main', HAND_OFF_AT + RELATION_DRAW_STEPS * (index - 1));
  return done(['d0', 'd1', 'd2', 'd3'], HAND_OFF_AT);
}

/**
 * A deep, narrow tree read top down, revealed depth first: each branch grows to its leaves before
 * the next begins. Names stand beside their marks, so no line runs through one.
 */
function adminConsole(names: ExampleNames): ExampleDraft {
  const { mark, link, done } = startDraft();
  const branches = [[2, 1], [1, 2, 1, 2], [2, 1, 1]];
  const nodeStep = 0.32;
  let at = 0;
  /* Every relation leaves the hub downward, so its name stands over it. */
  mark('p', 'project', [0, 0], at, { label: names.project, hub: true, labelSide: 'above' });
  branches.forEach((capabilities, index) => {
    const id = `d${index}`;
    const column = -160 + 160 * index;
    at += 0.6;
    /* A name stands on the side away from the hub's relation, which reaches the first branch from its right. */
    mark(id, 'domain', [column, 110], at, { label: names.domains[index], labelSide: index === 0 ? 'left' : 'right', from: 'p' });
    link('p', id);
    let above = id;
    capabilities.forEach((elements, depth) => {
      const capability = mark(`${id}c${depth}`, 'capability', [column, 172 + 62 * depth], (at += nodeStep), { from: above });
      link(above, capability.id);
      above = capability.id;
      for (let element = 0; element < elements; element += 1) {
        mark(`${capability.id}e${element}`, 'element', [column + 30, capability.v + (element - (elements - 1) / 2) * 22], (at += nodeStep), { from: capability.id });
        link(capability.id, `${capability.id}e${element}`);
      }
    });
  });
  return done();
}

/**
 * One hub and a dense ring of satellites: the domains step out round it, then everything beyond them
 * blooms in one sweep round the circle, in angle order, the nearer ring a beat ahead.
 */
function matchServer(names: ExampleNames): ExampleDraft {
  const { mark, link, done } = startDraft();
  const hub: Point = [0, 0];
  /* Clockwise from the top, so the domains' order is the sweep's. */
  const domains = [
    { angle: -50, capabilities: [{ angle: -82, elements: 4 }, { angle: -47, elements: 3 }, { angle: -17, elements: 4 }] },
    { angle: 50, capabilities: [{ angle: 21, elements: 3 }, { angle: 53, elements: 4 }, { angle: 82, elements: 3 }] },
    { angle: 130, capabilities: [{ angle: 98, elements: 4 }, { angle: 131, elements: 3 }, { angle: 161, elements: 4 }] },
    { angle: 230, capabilities: [{ angle: 199, elements: 3 }, { angle: 233, elements: 4 }, { angle: 262, elements: 3 }] },
  ];
  const sweepStart = 2.2;
  const sweepSteps = 6.4;
  const sweepAt = (angle: number) => sweepStart + (((angle + 90) % 360 + 360) % 360 / 360) * sweepSteps;
  mark('p', 'project', hub, 0, { label: names.project, hub: true, labelSide: 'right' });
  domains.forEach(({ angle, capabilities }, index) => {
    const id = `d${index}`;
    /* The hub's relation reaches each domain from inside the ring: an upper domain's name stands over it, a lower one's under it. */
    mark(id, 'domain', polar(hub, 100, angle), 0.6 + 0.35 * index, { label: names.domains[index], labelSide: Math.sin(angle * DEGREE) < 0 ? 'above' : 'below', from: 'p' });
    link('p', id);
    capabilities.forEach((capability, order) => {
      const capabilityId = `${id}c${order}`;
      mark(capabilityId, 'capability', polar(hub, 178, capability.angle), sweepAt(capability.angle), { from: id });
      link(id, capabilityId);
      for (let element = 0; element < capability.elements; element += 1) {
        const elementAngle = capability.angle + (element - (capability.elements - 1) / 2) * 8;
        mark(`${capabilityId}e${element}`, 'element', polar(hub, element % 2 === 0 ? 246 : 272, elementAngle), sweepAt(elementAngle) + 0.6, { from: capabilityId });
        link(capabilityId, `${capabilityId}e${element}`);
      }
    });
  });
  return done();
}

/**
 * A shop and its shipping as two centres under one project: both grow at once, a mirror of each
 * other, and the relations between them draw last.
 */
function shopLogistics(names: ExampleNames): ExampleDraft {
  const { mark, link, done } = startDraft();
  /* Outward first, then the two facing the other centre, which carry the relations across. */
  const capabilities = [{ angle: -150, elements: 2 }, { angle: -100, elements: 2 }, { angle: 172, elements: 2 }, { angle: -22, elements: 0 }, { angle: 18, elements: 0 }];
  mark('p', 'project', [0, -150], 0, { label: names.project, hub: true, labelSide: 'above' });
  [-1, 1].forEach((side, index) => {
    const id = `d${index}`;
    const centre: Point = [165 * side, 30];
    const mirror = (angle: number) => (side < 0 ? angle : 180 - angle);
    mark(id, 'domain', centre, 1, { label: names.domains[index], from: 'p', travel: true });
    /* The project only holds the two, so its lines stay faint; what runs between them leads. */
    link('p', id, 'relation');
    capabilities.forEach(({ angle, elements }, order) => {
      const capabilityId = `${id}c${order}`;
      const capability = mark(capabilityId, 'capability', polar(centre, 70, mirror(angle)), 4.2 + 0.55 * order, { from: id });
      link(id, capabilityId);
      for (let element = 0; element < elements; element += 1) {
        mark(`${capabilityId}e${element}`, 'element', polar(centre, 120, mirror(angle + (element - (elements - 1) / 2) * 20)), capability.at + 0.7 + 0.3 * element, { from: capabilityId });
        link(capabilityId, `${capabilityId}e${element}`);
      }
    });
  });
  link('d0', 'd1', 'main', 8);
  link('d0c3', 'd1c3', 'tree', 8.4);
  link('d0c4', 'd1c4', 'tree', 8.8);
  return done();
}

export const DOOR_EXAMPLES: readonly DoorExample[] = [
  { id: 'sales-pipeline', domainKeys: ['ingest', 'clean', 'load', 'reports'], stretch: 1.5, draw: salesPipeline },
  { id: 'fde-logistics', domainKeys: ['receiving', 'stock', 'dispatch', 'settlement'], stretch: 1.25, draw: fdeLogistics },
  { id: 'admin-console', domainKeys: ['users', 'permissions', 'auditLog'], stretch: 1.2, draw: adminConsole },
  { id: 'match-server', domainKeys: ['matchmaking', 'rankings', 'inventory', 'chat'], stretch: 1, draw: matchServer },
  { id: 'shop-logistics', domainKeys: ['orders', 'shipping'], stretch: 1.5, draw: shopLogistics },
];

export function doorExample(id: DoorExampleId): DoorExample {
  return DOOR_EXAMPLES.find((example) => example.id === id)!;
}

/** Room kept clear at the pane's edges, at the door's base size. */
const FRAME_MARGIN_PX = 8;
/** Steps a mark takes to land: rising out of its parent, or travelling from afar. */
const RISE_STEPS = 3;
const TRAVEL_STEPS = 5;
/**
 * The share of its arrival after which a mark or relation reads as in place: half way through,
 * `--motion-ease` has covered 80 % of the way and `--motion-ease-place` all of it. The light sets
 * out there, so nothing holds still between the build and the walk.
 */
const SETTLED_SHARE = 0.5;
/** A name fades in this many steps after its mark sets out, unless a mark is still passing it. */
const NAME_DELAY_STEPS = 2;
/** How far past its place `--motion-ease-place` carries a mark, as a share of its way. */
const OVERSHOOT_SHARE = 0.1;

/** The box a mark sweeps on its way in: from its source at 0.4 of its size to its place, and a little past it. */
function sweptBox(node: SceneNode): SceneBox {
  const reach = Math.hypot(node.fromX, node.fromY) * OVERSHOOT_SHARE;
  const start = { x: node.x + node.fromX, y: node.y + node.fromY, halfWidth: node.halfWidth * 0.4, halfHeight: node.halfHeight * 0.4 };
  return {
    left: Math.min(start.x - start.halfWidth, node.x - node.halfWidth - reach),
    right: Math.max(start.x + start.halfWidth, node.x + node.halfWidth + reach),
    top: Math.min(start.y - start.halfHeight, node.y - node.halfHeight - reach),
    bottom: Math.max(start.y + start.halfHeight, node.y + node.halfHeight + reach),
  };
}

/**
 * Each name's step: two after its mark sets out, or once every mark whose way in crosses the name
 * has landed, its own included, so nothing moves under a name already showing. O(n²).
 */
function nameSteps(nodes: readonly SceneNode[]): Map<string, number> {
  const swept = nodes.map((node) => ({ box: sweptBox(node), landed: node.at + (node.travel ? TRAVEL_STEPS : RISE_STEPS) }));
  const steps = new Map<string, number>();
  for (const node of nodes) {
    const name = labelBox(node);
    if (!name) continue;
    let at = node.at + NAME_DELAY_STEPS;
    for (const way of swept) if (boxesOverlap(way.box, name)) at = Math.max(at, way.landed);
    steps.set(node.id, at);
  }
  return steps;
}

function extents(node: SceneNode): { horizontal: AxisExtent; vertical: AxisExtent } {
  const box = labelBox(node);
  return {
    horizontal: { at: 0, before: Math.max(node.halfWidth, box ? node.x - box.left : 0), after: Math.max(node.halfWidth, box ? box.right - node.x : 0) },
    vertical: { at: 0, before: Math.max(node.halfHeight, box ? node.y - box.top : 0), after: Math.max(node.halfHeight, box ? box.bottom - node.y : 0) },
  };
}

/**
 * An example map framed to fill a `width` x `height` box: its drawing is laid out in its own units,
 * then the camera fits marks and names inside with even margins. O(n · fit steps + e).
 */
export function exampleScene(example: DoorExample, names: ExampleNames, width: number, height: number): ScenePicture {
  const scale = markScale(width, height);
  const draft = example.draw(names);
  const unplaced = draft.marks.map((mark): SceneNode => ({
    id: mark.id, shape: mark.shape, x: 0, y: 0, ...half(mark.shape, scale, mark.hub), label: mark.label, at: mark.at,
    fromX: 0, fromY: 0, travel: mark.travel, hub: mark.hub, ghost: false, labelSide: mark.labelSide,
  }));
  const reach = unplaced.map(extents);
  const fit = frameDrawing(
    reach.map((extent, index) => ({ ...extent.horizontal, at: draft.marks[index].u })),
    reach.map((extent, index) => ({ ...extent.vertical, at: draft.marks[index].v })),
    width,
    height,
    FRAME_MARGIN_PX * scale,
    example.stretch,
  );
  const nodes = new Map<string, SceneNode>();
  draft.marks.forEach((mark, index) => {
    const x = fit.x.offset + mark.u * fit.x.scale;
    const y = fit.y.offset + mark.v * fit.y.scale;
    const from = mark.from;
    nodes.set(mark.id, {
      ...unplaced[index], x, y,
      fromX: from ? (from[0] - mark.u) * fit.x.scale : 0,
      fromY: from ? (from[1] - mark.v) * fit.y.scale : 0,
    });
  });
  const nameAt = nameSteps([...nodes.values()]);
  for (const [id, at] of nameAt) nodes.set(id, { ...nodes.get(id)!, labelAt: at });
  const edges: SceneEdge[] = draft.relations.map((relation) => ({
    from: relation.from,
    to: relation.to,
    tier: relation.tier,
    at: relation.at ?? relationAt(nodes.get(relation.from)!, nodes.get(relation.to)!),
  }));
  const arrivals = [
    ...[...nodes.values()].map((node) => ({ at: node.at, steps: node.travel ? TRAVEL_STEPS : RISE_STEPS })),
    ...edges.map((edge) => ({ at: edge.at, steps: RELATION_DRAW_STEPS })),
  ];
  const landed = Math.max(...arrivals.map((arrival) => arrival.at + arrival.steps));
  const settled = Math.max(...arrivals.map((arrival) => arrival.at + arrival.steps * SETTLED_SHARE));
  const walks = draft.tour.length > 1;
  return {
    width, height, scale, nodes: [...nodes.values()], edges, rows: [], leads: [], panel: null,
    tour: walks ? draft.tour : [], end: Math.ceil(landed), arrival: 'each', islands: null,
    ...(walks ? { pathAt: draft.walkAt ?? settled } : {}),
  };
}

