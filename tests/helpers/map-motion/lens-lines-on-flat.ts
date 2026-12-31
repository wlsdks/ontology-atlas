import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { MapConcept, MapRelation } from "@/shared/lib/open-vault/view-layout/map-graph";
import type { Box, DialFrameInput, DialModel, DialScene, Point } from "@/widgets/ontology-map/dial/dial-shapes";
import { lastDrawnNames, paintFlatGraphFrame } from "@/widgets/ontology-map/flat-graph/frame";
import { cameraOn, FRAME_MS, H, model as dogfood, placedScene, scene as dogfoodScene, TOKENS, W } from "./flat-frames";
import judgedVault from "../../fixtures/map-vault/dogfood-graph-with-lines.json";
import { mapModelOf } from "../map-model";
import type { FrameInputs } from "@/widgets/ontology-map/ui/frame-draw/frame-begin";
import { lensDialInput } from "@/widgets/ontology-map/ui/frame-draw/lens/lens-frame";
import { nextLensView } from "@/widgets/ontology-map/ui/frame-draw/lens/lens-view";
import { lineEndMarks, nextLineSet, withChosenLine, type LensLineSet, type LineSight, type MapLensLine } from "@/widgets/ontology-map/ui/frame-draw/lens/lines/line-set";
import { lastLinePlan, paintLineOverlay, type LineRoom } from "@/widgets/ontology-map/ui/frame-draw/lens/lines/lines-frame";
import type { LensLinePlan } from "@/widgets/ontology-map/ui/frame-draw/lens/lines/plan-lines";

/** The lens's lines over real Flat frames, painted one by one with no browser round them. */

export interface World {
  model: DialModel;
  scene: DialScene;
}

/** The frozen copy of the repository's own vault every Flat test draws. */
export const DOGFOOD: World = { model: dogfood, scene: dogfoodScene };

function worldOf(nodes: readonly MapConcept[], edges: readonly MapRelation[]): World {
  const model = mapModelOf(nodes, edges);
  return { model, scene: placedScene(model) };
}

/** The same vault on 2026-12-31, frozen too: the map on which the lines' crowded pairs were judged. */
export function judgedDogfood(): World {
  return worldOf(
    judgedVault.nodes.map(([id, label]) => ({ id: id!, label: label!, kind: id!.split(":")[0] as MapConcept["kind"] })),
    judgedVault.edges.map(([source, target, relationType]) => ({ source: source!, target: target!, relationType: relationType as MapRelation["relationType"] })),
  );
}

const SAMPLE = join(process.cwd(), "samples/storefront");
const idOf = (slug: string) => slug.replace(/^domains\//, "domain:").replace(/^capabilities\//, "capability:").replace(/^elements\//, "element:");
const fieldOf = (text: string, field: string) => new RegExp(`^${field}: (.+)$`, "m").exec(text)?.[1]?.replace(/^"|"$/g, "");
const listOf = (text: string, field: string) => (/^\[(.*)\]$/.exec(fieldOf(text, field) ?? "")?.[1] ?? "").split(",").map((entry) => entry.trim()).filter(Boolean);

/** The storefront sample as the map's model, its project first. */
export function storefront(): World {
  const nodes: MapConcept[] = [{ id: "project:storefront", label: "Storefront", kind: "project" }];
  const edges: MapRelation[] = [];
  for (const [folder, kind] of [["domains", "domain"], ["capabilities", "capability"], ["elements", "element"]] as const) {
    for (const file of readdirSync(join(SAMPLE, folder)).sort()) {
      const text = readFileSync(join(SAMPLE, folder, file), "utf8");
      const id = `${kind}:${file.replace(/\.md$/, "")}`;
      nodes.push({ id, label: fieldOf(text, "title") ?? id, kind });
      const domain = fieldOf(text, "domain");
      if (kind === "domain") edges.push({ source: "project:storefront", target: id, relationType: "contains" });
      if (domain) edges.push({ source: idOf(domain), target: id, relationType: "contains" });
      for (const target of listOf(text, "elements")) edges.push({ source: id, target: idOf(target), relationType: "contains" });
      for (const target of listOf(text, "dependencies")) edges.push({ source: id, target: idOf(target), relationType: "depends_on" });
    }
  }
  return worldOf(nodes, edges);
}

/** Where a camera looks: the world point at the free map's middle, and how far in past the whole map. */
export interface View {
  centre: Point;
  zoom: number;
}

const FREE: Box = { minX: 24, minY: 24, maxX: W - 24, maxY: H - 24 };
const ROOM = 0.7;
const DEEPEST_ZOOM = 4;

/** The view that frames the lines' ends, as the lens does when it opens. */
export function framing({ scene, model }: World, lines: readonly MapLensLine[]): View {
  const { positions, extent } = scene.graph!;
  const ends = lines.flatMap(({ from, to }) => [from, to]).flatMap((id) => (id === null ? [] : positions.get(id) ?? positions.get(model.capabilityOf.get(id) ?? "") ?? []));
  const [minX, maxX, minY, maxY] = [Math.min(...ends.map(({ x }) => x)), Math.max(...ends.map(({ x }) => x)), Math.min(...ends.map(({ y }) => y)), Math.max(...ends.map(({ y }) => y))];
  const fit = Math.min((FREE.maxX - FREE.minX) / (extent.maxX - extent.minX), (FREE.maxY - FREE.minY) / (extent.maxY - extent.minY));
  const wanted = ROOM * Math.min((FREE.maxX - FREE.minX) / Math.max(1, maxX - minX), (FREE.maxY - FREE.minY) / Math.max(1, maxY - minY));
  return { centre: { x: (minX + maxX) / 2, y: (minY + maxY) / 2 }, zoom: Math.min(DEEPEST_ZOOM, Math.max(1, wanted / fit)) };
}

/** What a frame shows of the lens: the plan of its lines, and every name standing on the map. */
export interface Seen {
  plan: LensLinePlan;
  names: { id: string; text: string; box: Box }[];
}

export class LinesOnFlat {
  free: Box = FREE;
  set: LensLineSet;
  view: View;
  hovered: string | null = null;
  selected: string | null = null;
  /** What lies over the canvas outside the free map. */
  chrome: readonly Box[] = [];
  /** How often the lines took their places or changed their look, each of which wakes the map. */
  wakes = 0;
  /** Each telling of which disc every end stands on. */
  readonly told: ReadonlyMap<string, string>[] = [];
  readonly sight: LineSight = { wanted: null };
  #now = 0;
  #room: LineRoom | undefined;
  readonly #world: World;
  readonly #camera: ReturnType<typeof cameraOn>;
  readonly #lens: NonNullable<ReturnType<typeof nextLensView>>;

  constructor(world: World, lines: readonly MapLensLine[], view: View = framing(world, lines)) {
    this.view = view;
    this.#world = world;
    this.#camera = cameraOn(null, {}, world, FREE);
    this.#lens = nextLensView(null, lineEndMarks(lines), 0, false)!;
    this.set = nextLineSet(null, lines, null, this.#wiring());
  }

  #wiring() {
    return { now: this.#now, wake: () => { this.wakes += 1; }, tellStands: (stands: ReadonlyMap<string, string>) => { this.told.push(stands); }, sight: this.sight };
  }

  choose(line: MapLensLine | null): void {
    this.set = withChosenLine(this.set, line);
  }

  replace(lines: readonly MapLensLine[]): void {
    this.set = nextLineSet(this.set, lines, null, this.#wiring());
  }

  /** Paints frames for `ms`, by default until everything stands, and answers what the last one shows. */
  run(ms = 1500): Seen {
    for (const end = this.#now + ms; this.#now < end;) this.#paint();
    const names = lastDrawnNames().flatMap(({ name: { id, text, box, dx, dy }, x, y, fading, ink }) =>
      fading || ink < 0.01 ? [] : [{ id, text, box: { minX: x - dx + box.minX, maxX: x - dx + box.maxX, minY: y - dy + box.minY, maxY: y - dy + box.maxY } }]);
    return { plan: lastLinePlan()!, names };
  }

  #paint(): void {
    this.#now += FRAME_MS;
    const { centre, zoom } = this.view;
    const base = this.#camera(zoom, {});
    const middle = { x: (FREE.minX + FREE.maxX) / 2, y: (FREE.minY + FREE.maxY) / 2 };
    const toScreen = (x: number, y: number): Point => ({ x: middle.x + (x - centre.x) * base.scale, y: middle.y + (y - centre.y) * base.scale });
    const still = (value: number) => ({ value, velocity: 0 });
    const frame = {
      ctx: base.ctx, now: this.#now, reducedMotion: false, hoveredNodeId: this.hovered, focusedNodeId: this.selected, panelInsets: { nameObstacles: this.chrome },
      camera: { x: still(centre.x), y: still(centre.y), scale: still(base.scale) },
      dial: { lens: { ...this.#lens, lines: this.set } }, tokens: { pathRestAlpha: 0.3, canvasBgNear: "#101014" },
    } as unknown as FrameInputs;
    const { positions } = this.#world.scene.graph!;
    const over: Partial<DialFrameInput> = {
      ...lensDialInput(frame), lensTagBoxes: this.#room?.boxes, lensLinePaths: this.#room?.paths, now: this.#now, hoveredNodeId: this.hovered, focusedNodeId: this.selected, toScreen,
      nodeScreen: (id) => { const p = positions.get(id); return p ? toScreen(p.x, p.y) : null; }, freeRect: this.free,
    };
    paintFlatGraphFrame({ ...base, ...over }, TOKENS);
    this.#room = paintLineOverlay(frame, this.set, { ramp: 1, isOpen: true, free: this.free, tagRadiusPx: 3 });
  }
}
