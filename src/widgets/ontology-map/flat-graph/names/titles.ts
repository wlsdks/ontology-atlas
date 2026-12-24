import type { MeasureText } from "../../dial/dial-shapes";
import type { Box, DialLabels, DialModel, DialProject, Point } from "../../dial/dial-shapes";
import { FONT_WEIGHT } from "@/shared/ui/tokens/font-weight";
import { domainPartners } from "../../dial/domain-partners";
import type { FlatGraphLayout, FlatGraphTitle } from "../flat-graph-shapes";
import type { HubBlock } from "../line-bow";
import { capabilityDiscRadiusPx, drawnGrowth, graphDiscRadiusPx, ORPHAN_ROOM } from "../marks";
import type { NameInput, NamePiece, PlacedName } from "./placed-name";
import { grown } from "./zoom-step";

export function font(weight: number, px: number, family: string): string {
  return `${weight} ${px}px ${family}`;
}

export type DomainBlockInput = Pick<NameInput, "model" | "tokens" | "labels" | "measureText" | "fontFamily" | "staleByDomain" | "discRadius">;

const reachByModel = new WeakMap<DialModel, Map<string, { needs: number; neededBy: number }>>();

/** How many partner domains a domain depends on and is used by, counted once per model. O(flows) per domain. */
function domainReach(model: DialModel, domainId: string): { needs: number; neededBy: number } {
  let byDomain = reachByModel.get(model);
  if (!byDomain) reachByModel.set(model, (byDomain = new Map()));
  let reach = byDomain.get(domainId);
  if (!reach) {
    const { needs, usedBy } = domainPartners(model.flows, domainId);
    byDomain.set(domainId, (reach = { needs: needs.length, neededBy: usedBy.length }));
  }
  return reach;
}

/**
 * A domain's caption at rest: the partner domains it depends on and is used by, or that it has
 * none, so the resting map states connections rather than sizes. Among several projects a domain in
 * none says that first. Labels without the reach words keep the membership count.
 */
export function restingCaption(labels: DialLabels, model: DialModel, domainId: string): string {
  const d = model.domainById.get(domainId)!;
  const reach = reachText(labels, domainReach(model, domainId)) ?? labels.reachNone?.() ?? labels.units(d.capabilityCount, d.elementCount);
  const alone = model.projects.length > 1 && !model.projectOf.has(domainId) ? labels.noProject?.() : undefined;
  return alone ? `${alone} · ${reach}` : reach;
}

/**
 * A domain's name and caption. A selected domain's reach line takes the caption's row, the same
 * words the resting caption draws, in the selection's ink. On a layout fitted to the name rows
 * the resting caption draws only a stale count, the one fact in it that asks for attention.
 */
export function domainBlock(input: DomainBlockInput, domainId: string, reachLine: string | null = null, captionRests = false): PlacedName[] {
  const { model, tokens: t, labels, measureText, fontFamily } = input;
  const d = model.domainById.get(domainId)!;
  const r = input.discRadius(domainId);
  const nameFont = font(FONT_WEIGHT.strong, t.domainNamePx, fontFamily);
  const nameW = measureText(d.label, nameFont);
  const nameY = r + t.nameGapPx + t.domainNamePx / 2;
  const out: PlacedName[] = [{
    id: domainId, role: "domain", text: d.label, font: nameFont, dx: 0, dy: nameY, align: "center",
    box: { minX: -nameW / 2 - t.namePadPx, maxX: nameW / 2 + t.namePadPx, minY: nameY - t.domainNamePx / 2 - t.namePadPx, maxY: nameY + t.domainNamePx / 2 + t.namePadPx },
  }];
  if (labels) {
    const stale = input.staleByDomain?.get(domainId) ?? 0;
    const caption = restingCaption(labels, model, domainId);
    const text = captionRests ? labels.stale(stale) : stale > 0 ? `${caption} · ${labels.stale(stale)}` : caption;
    const captionFont = font(400, t.captionPx, fontFamily);
    const y = nameY + t.domainNamePx / 2 + t.captionGapPx + t.captionPx / 2;
    if (reachLine) {
      const figures = tabularPieces(reachLine, captionFont, measureText);
      const min = -figures.width / 2;
      out.push({
        id: domainId, role: "reach", text: reachLine, font: captionFont, dx: 0, dy: y, align: "center",
        box: { minX: min - t.namePadPx, maxX: -min + t.namePadPx, minY: y - t.captionPx / 2 - t.namePadPx, maxY: y + t.captionPx / 2 + t.namePadPx },
        pieces: figures.pieces.map((p) => ({ text: p.text, dx: min + p.dx })),
      });
    } else if (!captionRests || stale > 0) {
      // Its figures sit in the cells the selected reach line uses, so selecting the domain moves no glyph.
      const figures = tabularPieces(text, captionFont, measureText);
      const min = -figures.width / 2;
      out.push({
        id: domainId, role: "units", text, font: captionFont, dx: 0, dy: y, align: "center",
        box: { minX: min - t.namePadPx, maxX: -min + t.namePadPx, minY: y - t.captionPx / 2 - t.namePadPx, maxY: y + t.captionPx / 2 + t.namePadPx },
        pieces: figures.pieces.map((p) => ({ text: p.text, dx: min + p.dx })),
      });
    }
  }
  return out;
}

/**
 * A domain block moved above its disc, its lines in the same order: where a partner domain's title
 * goes when a lit domain line would run through it below, so the line meets the disc.
 */
export function blockAbove(block: readonly PlacedName[]): PlacedName[] {
  let top = Infinity;
  let bottom = -Infinity;
  for (const n of block) {
    top = Math.min(top, n.box.minY);
    bottom = Math.max(bottom, n.box.maxY);
  }
  const shift = -(top + bottom);
  return block.map((n) => ({ ...n, dy: n.dy + shift, box: { ...n.box, minY: n.box.minY + shift, maxY: n.box.maxY + shift } }));
}

/** The sides of its disc a title may stand on where a folder holds several projects, a project's in this order. */
export const TITLE_SIDES = ["above", "below", "right", "left"] as const;
export type TitleSide = (typeof TITLE_SIDES)[number];

/** A block that stands centred under its disc of radius `r`, moved to `side` of it with its lines in the same order. */
export function blockOnSide(block: readonly PlacedName[], side: TitleSide, r: number, gapPx: number, padPx: number): PlacedName[] {
  if (side === "below") return [...block];
  if (side === "above") return blockAbove(block);
  const shiftY = -(Math.min(...block.map((n) => n.box.minY)) + Math.max(...block.map((n) => n.box.maxY))) / 2;
  return block.map((n) => {
    const shiftX = (side === "right" ? 1 : -1) * (r + gapPx + (n.box.maxX - n.box.minX) / 2 - padPx);
    return { ...n, dx: n.dx + shiftX, dy: n.dy + shiftY, box: { minX: n.box.minX + shiftX, maxX: n.box.maxX + shiftX, minY: n.box.minY + shiftY, maxY: n.box.maxY + shiftY } };
  });
}

type Way = readonly [across: number, down: number];
const SIDES: readonly Way[] = [[0, 1], [0, -1], [1, 0], [-1, 0]];
const CORNERS: readonly Way[] = [[1, 1], [-1, 1], [1, -1], [-1, -1]];
/** Between a side and a corner: at the side marked 1, with the name's end level with the disc's centre. */
const SLID: readonly Way[] = [[1, -0.5], [1, 0.5], [-1, -0.5], [-1, 0.5], [0.5, 1], [-0.5, 1], [0.5, -1], [-0.5, -1]];
/** Where a domain's name may stand once its four sides are taken, in the order tried: at its disc, then every way again one name row farther out. */
const DOMAIN_SPARE_PLACES: readonly (readonly [Way, rowsOut: number])[] = [
  ...[...CORNERS, ...SLID].map((way) => [way, 0] as const),
  ...[...SIDES, ...CORNERS, ...SLID].map((way) => [way, 1] as const),
];
export const DOMAIN_SPARE_COUNT = DOMAIN_SPARE_PLACES.length;

/** A block moved to the spare place `index` of a disc of radius `r`: its glyphs keep the gap of a side from the disc, and more farther out. */
export function blockOnSparePlace(block: readonly PlacedName[], index: number, r: number, t: Pick<NameInput["tokens"], "nameGapPx" | "namePadPx" | "domainNamePx">): PlacedName[] {
  const [[across, down], rowsOut] = DOMAIN_SPARE_PLACES[index]!;
  const [outX, outY] = [Math.trunc(across), Math.trunc(down)];
  const off = (r + t.nameGapPx + rowsOut * t.domainNamePx) / Math.hypot(outX, outY);
  const halfWidth = Math.max(...block.map((n) => n.box.maxX - n.box.minX)) / 2 - t.namePadPx;
  const top = Math.min(...block.map((n) => n.box.minY)) + t.namePadPx;
  const bottom = Math.max(...block.map((n) => n.box.maxY)) - t.namePadPx;
  const x = outX * off + Math.sign(across) * halfWidth;
  const y = outY * off + (Math.sign(down) * (bottom - top)) / 2 - (top + bottom) / 2;
  return block.map((n) => ({ ...n, dx: n.dx + x, dy: n.dy + y, box: { minX: n.box.minX + x, maxX: n.box.maxX + x, minY: n.box.minY + y, maxY: n.box.maxY + y } }));
}

/** Whether a domain's title may take the side above its disc: a far end of a focused domain's lines. */
export function titleMayRise(input: Pick<NameInput, "model" | "focusId" | "named">, domainId: string): boolean {
  const focus = input.focusId;
  return focus !== null && focus !== domainId && input.model.domainById.has(focus) && input.named.has(domainId);
}

/** The selected domain's reach line, null for any other domain or picture. */
export function domainReachLine(input: Pick<NameInput, "selected" | "focusId" | "labels" | "reach">, domainId: string): string | null {
  return input.selected && input.focusId === domainId ? reachText(input.labels, input.reach) : null;
}

/**
 * Each domain's name and caption block at the overview, which the layout keeps clear of members,
 * wide enough for its resting caption and the reach line that takes that row when the domain is
 * selected; `name` measures the name row alone. Of several projects each has its own block too,
 * with the air its name keeps from a domain's name above. O(flows × D).
 */
export function domainTitleBlocks(input: Omit<DomainBlockInput, "staleByDomain" | "discRadius">, rows: "all" | "name" = "all"): Map<string, FlatGraphTitle> {
  const blocks = new Map<string, FlatGraphTitle>();
  const block: DomainBlockInput = { ...input, staleByDomain: null, discRadius: () => input.tokens.domainDiscPx };
  for (const d of input.model.domains) {
    const reachLine = reachText(input.labels, domainReach(input.model, d.id));
    const drawn = [...domainBlock(block, d.id), ...(reachLine ? domainBlock(block, d.id, reachLine) : [])];
    const boxes = drawn.filter((n) => rows === "all" || n.role === "domain").map((n) => n.box);
    blocks.set(d.id, {
      halfWidthPx: Math.max(...boxes.map((b) => Math.max(-b.minX, b.maxX))),
      topPx: Math.min(...boxes.map((b) => b.minY)),
      bottomPx: Math.max(...boxes.map((b) => b.maxY)),
    });
  }
  if (input.model.projects.length > 1) {
    for (const project of input.model.projects) {
      const { halfWidthPx, topPx, bottomPx } = extentOf(projectLines(block, project, "above"));
      blocks.set(project.id, { halfWidthPx: Math.max(halfWidthPx, input.tokens.projectDiscPx), topPx: topPx - input.tokens.projectNameAirPx, bottomPx: Math.max(bottomPx, input.tokens.projectDiscPx) });
    }
  }
  return blocks;
}

/**
 * How far the project's name above the hub and its two caption lines below reach from the hub's
 * centre at the overview. The layout keeps every cluster outside that circle; the lines' ends reach
 * past it sideways, where a cluster's own title already holds its members off. O(1).
 */
export function hubBlockReachPx(input: Pick<NameInput, "model" | "tokens">): number {
  const { model, tokens: t } = input;
  if (model.projectId === null) return 0;
  const nameTop = t.projectDiscPx + t.nameGapPx + t.projectNamePx + t.namePadPx;
  const captionBottom = t.projectDiscPx + t.nameGapPx + 2 * t.captionPx + t.captionGapPx + t.namePadPx;
  return Math.max(nameTop, captionBottom);
}

type ProjectLineInput = Pick<NameInput, "model" | "tokens" | "labels" | "measureText" | "fontFamily" | "discRadius">;
type ProjectBlockInput = ProjectLineInput & Pick<NameInput, "layout" | "zoomFloorScale">;

/** One centred line of a project's block. */
function projectLine(input: ProjectLineInput, id: string, role: "project" | "units", text: string, f: string, heightPx: number, y: number): PlacedName {
  const w = input.measureText(text, f);
  const pad = input.tokens.namePadPx;
  return { id, role, text, font: f, dx: 0, dy: y, align: "center", box: { minX: -w / 2 - pad, maxX: w / 2 + pad, minY: y - heightPx / 2 - pad, maxY: y + heightPx / 2 + pad } };
}

/**
 * A project's name above its disc. Among several projects a caption between the two says that the
 * mark is a project, and that it holds no domain when it holds none, so it reads as one beside the
 * domains without the key; the other sides stand the two there in the same order. `captioned` false
 * leaves the caption out.
 */
export function projectLines(input: ProjectLineInput, project: DialProject, side: TitleSide, captioned = true): PlacedName[] {
  const { model, tokens: t, labels, fontFamily } = input;
  if (!project.label) return [];
  const nameFont = font(FONT_WEIGHT.strong, t.projectNamePx, fontFamily);
  const r = input.discRadius(project.id);
  const words = captioned && model.projects.length > 1 ? [labels?.project?.(), project.domainIds.length === 0 ? labels?.noDomains?.() : undefined].filter((word) => word) : [];
  if (side === "right" || side === "left") return blockOnSide(projectLines(input, project, "below", captioned), side, r, t.nameGapPx, t.namePadPx);
  if (words.length === 0) return [projectLine(input, project.id, "project", project.label, nameFont, t.projectNamePx, (side === "above" ? -1 : 1) * (r + t.nameGapPx + t.projectNamePx / 2))];
  const captionFont = font(400, t.captionPx, fontFamily);
  const top = side === "above" ? -r - t.nameGapPx - t.captionPx - t.captionGapPx - t.projectNamePx : r + t.nameGapPx;
  return [
    projectLine(input, project.id, "project", project.label, nameFont, t.projectNamePx, top + t.projectNamePx / 2),
    projectLine(input, project.id, "units", words.join(" · "), captionFont, t.captionPx, top + t.projectNamePx + t.captionGapPx + t.captionPx / 2),
  ];
}

/** How far off its disc's row a project's name may stand, and how far aside of the disc, in name rows. */
const OFF_MARK_ROWS = [1, 1.25, 1.5, 1.75, 2, 2.25] as const;
const OFF_MARK_ASIDE = [0, 0.125, 0.25, 0.375, 0.5, 0.75, 1] as const;

/** How many places off its disc a project's name may take: each row and aside, on either side, over and under. */
export const OFF_MARK_COUNT = OFF_MARK_ROWS.length * OFF_MARK_ASIDE.length * 4;

/** The places near its disc a project's name takes when no side of it is clear, the nearest first, each tied to it by a leader. */
export function projectPlacesOffMark(input: ProjectLineInput, project: DialProject): PlacedName[][] {
  const { tokens: t } = input;
  const name = projectLines(input, project, "below", false)[0];
  if (!name) return [];
  const width = name.box.maxX - name.box.minX - 2 * t.namePadPx;
  const row = t.projectNamePx + 2 * t.namePadPx;
  const x = input.discRadius(project.id) + t.nameGapPx;
  return OFF_MARK_ROWS.flatMap((rows) => OFF_MARK_ASIDE.map((aside) => ({ dx: x + aside * row, dy: rows * row })))
    .sort((a, b) => Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy))
    .flatMap(({ dx, dy }) => [[1, -1], [-1, -1], [1, 1], [-1, 1]].map(([h, v]) => [{
      ...name, dx: h! * dx, dy: v! * dy, align: h === 1 ? "left" as const : "right" as const, leader: true,
      box: { minX: (h === 1 ? dx : -dx - width) - t.namePadPx, maxX: (h === 1 ? dx + width : -dx) + t.namePadPx, minY: v! * dy - row / 2, maxY: v! * dy + row / 2 },
    }]));
}

function extentOf(lines: readonly PlacedName[]): FlatGraphTitle {
  return lines.reduce<FlatGraphTitle>((all, { box }) => ({
    halfWidthPx: Math.max(all.halfWidthPx, -box.minX, box.maxX),
    topPx: Math.min(all.topPx, box.minY),
    bottomPx: Math.max(all.bottomPx, box.maxY),
  }), { halfWidthPx: 0, topPx: 0, bottomPx: 0 });
}

/** The side each project's block stands on, kept while the layout, the camera's floor and the font stand. */
const sidesByLayout = new WeakMap<FlatGraphLayout, { floor: number; font: string; sides: ReadonlyMap<string, TitleSide> }>();

/** Every disc of the layout as the overview at scale `floor` draws it: its id, place and radius in px. O(V). */
function discsAtFloor(input: Pick<ProjectBlockInput, "model" | "layout" | "tokens">, floor: number, growth: number): { id: string; at: Point; r: number }[] {
  const { model, layout, tokens: t } = input;
  const out: { id: string; at: Point; r: number }[] = [];
  const add = (id: string, r: number) => {
    const at = layout.positions.get(id);
    if (at) out.push({ id, at, r });
  };
  for (const { id } of model.projects) add(id, graphDiscRadiusPx("project", 0, t, growth));
  for (const c of layout.clusters) {
    add(c.domainId, graphDiscRadiusPx("domain", 0, t, growth));
    for (const item of c.items) if (!item.direct) add(item.id, capabilityDiscRadiusPx(layout, c.domainId, item.elementIds.length, t, floor, growth));
  }
  for (const id of layout.orphanIds) add(id, capabilityDiscRadiusPx(layout, ORPHAN_ROOM, 0, t, floor, growth));
  return out;
}

/**
 * Which side of its disc each of several projects' names stands on: above, or below where a domain's
 * title stands within `projectNameAirPx` over it there and the two would read as one name and its
 * second line. Where a mark or another project's name is in the way of both, the first of the four
 * sides clear of them, with its caption or else without. Decided at the least zoom, where titles
 * stand closest, so no zoom turns a name over. O(projects × (V + projects)), once per layout.
 */
function projectSides(input: ProjectBlockInput): ReadonlyMap<string, TitleSide> {
  const { model, layout, tokens: t } = input;
  const floor = input.zoomFloorScale ?? 0;
  const kept = sidesByLayout.get(layout);
  if (kept && kept.floor === floor && kept.font === input.fontFamily) return kept.sides;
  const sides = new Map<string, TitleSide>();
  if (floor > 0) {
    const growth = drawnGrowth(model, layout, t, 1, floor);
    const at = { ...input, staleByDomain: null, discRadius: (id: string) => graphDiscRadiusPx(model.domainById.has(id) ? "domain" : "project", 0, t, growth) };
    const titles = layout.clusters.map(({ domainId }) => ({ at: layout.positions.get(domainId)!, box: extentOf(domainBlock(at, domainId, null, layout.compactTitles)) }));
    const discs = discsAtFloor(input, floor, growth);
    const held: { at: Point; box: Box }[] = [];
    for (const project of model.projects) {
      const own = layout.positions.get(project.id);
      if (!own || !project.label) continue;
      const underTitle = (side: "above" | "below") => {
        const block = extentOf(projectLines(at, project, side));
        return titles.some((title) => {
          const dy = (title.at.y - own.y) * floor;
          return Math.abs(title.at.x - own.x) * floor < title.box.halfWidthPx + block.halfWidthPx
            && dy + title.box.bottomPx + t.projectNameAirPx > block.topPx && dy - t.domainDiscPx * growth < block.bottomPx;
        });
      };
      const clear = (lines: readonly PlacedName[]) => lines.every((line) => {
        const box = grown(line.box, -t.namePadPx);
        const near = (o: Point) => ({ x: (o.x - own.x) * floor, y: (o.y - own.y) * floor });
        return discs.every((d) => {
          if (d.id === project.id) return true;
          const p = near(d.at);
          return Math.hypot(Math.max(box.minX - p.x, 0, p.x - box.maxX), Math.max(box.minY - p.y, 0, p.y - box.maxY)) >= d.r;
        }) && held.every((o) => {
          const p = near(o.at);
          return line.box.minX >= p.x + o.box.maxX || line.box.maxX <= p.x + o.box.minX || line.box.minY >= p.y + o.box.maxY || line.box.maxY <= p.y + o.box.minY;
        });
      });
      const wanted: TitleSide = underTitle("above") && !underTitle("below") ? "below" : "above";
      const order = [wanted, ...TITLE_SIDES.filter((side) => side !== wanted)];
      const place = [true, false].flatMap((captioned) => order.map((side) => ({ side, lines: projectLines(at, project, side, captioned) }))).find(({ lines }) => clear(lines));
      // Held at its name alone: a caption gives way to another project's name.
      if (place) held.push({ at: own, box: grown(projectLines(at, project, place.side, false)[0]!.box, -t.namePadPx) });
      const side = place?.side ?? wanted;
      if (side !== "above") sides.set(project.id, side);
    }
  }
  sidesByLayout.set(layout, { floor, font: input.fontFamily, sides });
  return sides;
}

/** The side of its disc a project's name stands on over the whole zoom. */
export function projectPlace(input: ProjectBlockInput, id: string): TitleSide {
  return input.model.projects.length > 1 ? projectSides(input).get(id) ?? "above" : "above";
}

/** A project's name, and among several its caption, on the side of its disc it stands on. */
export function projectBlock(input: ProjectBlockInput, project: DialProject): PlacedName[] {
  return projectLines(input, project, projectPlace(input, project.id));
}

/** Each named project's block and disc about its centre: what the lines between domains pass beside. */
export function hubBlocksOf(input: ProjectBlockInput): HubBlock[] {
  const { model, layout, tokens: t, measureText, fontFamily, zoomFloorScale: floor = 0 } = input;
  const least = floor > 0 ? graphDiscRadiusPx("project", 0, t, drawnGrowth(model, layout, t, 1, floor)) : null;
  return model.projects.flatMap((project): HubBlock[] => {
    const at = layout.positions.get(project.id);
    if (at === undefined || !project.label) return [];
    const r = input.discRadius(project.id);
    if (model.projects.length === 1) return [{ id: project.id, at, halfWidthPx: measureText(project.label, font(FONT_WEIGHT.strong, t.projectNamePx, fontFamily)) / 2, upPx: r + t.nameGapPx + t.projectNamePx, downPx: r }];
    const side = projectPlace(input, project.id);
    // A name beside its disc is not passed round: the lines to the domains there would swing out past it.
    const block = extentOf(side === "right" || side === "left" ? [] : projectBlock(input, project));
    return [{ id: project.id, at, halfWidthPx: Math.max(r, block.halfWidthPx - t.namePadPx), upPx: Math.max(r, -block.topPx - t.namePadPx), downPx: Math.max(r, block.bottomPx - t.namePadPx), gainedPx: least === null ? 0 : r - least }];
  });
}

/** Text runs with each digit centred in a cell as wide as the widest digit, so figures align as `tnum` would. */
export function tabularPieces(text: string, f: string, measureText: MeasureText): { pieces: NamePiece[]; width: number } {
  let cell = 0;
  for (let d = 0; d <= 9; d += 1) cell = Math.max(cell, measureText(String(d), f));
  const pieces: NamePiece[] = [];
  let x = 0;
  let run = "";
  const flush = () => {
    if (!run) return;
    pieces.push({ text: run, dx: x });
    x += measureText(run, f);
    run = "";
  };
  for (const ch of text) {
    if (ch < "0" || ch > "9") {
      run += ch;
      continue;
    }
    flush();
    pieces.push({ text: ch, dx: x + (cell - measureText(ch, f)) / 2 });
    x += cell;
  }
  flush();
  return { pieces, width: x };
}

/** The reach line's text: zero sides are left out, and nothing at all is null. */
export function reachText(labels: DialLabels | null, reach: { needs: number; neededBy: number } | null): string | null {
  if (!labels || !reach) return null;
  const parts: string[] = [];
  if (reach.needs > 0 && labels.reachNeeds) parts.push(labels.reachNeeds(reach.needs));
  if (reach.neededBy > 0 && labels.reachNeededBy) parts.push(labels.reachNeededBy(reach.neededBy));
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** The row the project's caption draws on under its disc, padded like a name. O(1). */
export function hubCaptionBox(input: NameInput): Box | null {
  const { model, tokens: t } = input;
  if (!input.hubCaption || model.projectId === null || !input.layout.positions.has(model.projectId)) return null;
  const w = input.measureText(input.hubCaption, font(FONT_WEIGHT.signature, t.captionPx, input.fontFamily));
  const y = input.discRadius(model.projectId) + t.nameGapPx + t.captionPx / 2;
  return { minX: -w / 2 - t.namePadPx, maxX: w / 2 + t.namePadPx, minY: y - t.captionPx / 2 - t.namePadPx, maxY: y + t.captionPx / 2 + t.namePadPx };
}

/** The concepts outside every domain, captioned once under their group with the count. */
export function orphanCaption(input: NameInput, scale: number): PlacedName | null {
  const { layout, tokens: t, labels, measureText, fontFamily } = input;
  const first = layout.orphanIds[0];
  if (first === undefined || !labels) return null;
  const at = layout.positions.get(first)!;
  let minX = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const id of layout.orphanIds) {
    const p = layout.positions.get(id)!;
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  const count = layout.orphanIds.length;
  const text = labels.noDomain?.(count) ?? labels.orphans(count);
  const f = font(400, t.captionPx, fontFamily);
  const w = measureText(text, f);
  const ringPx = input.selected ? t.selectedRingGapPx + t.selectedRingPx : 0;
  const r = Math.max(...layout.orphanIds.map((id) => input.discRadius(id) + (id === input.focusId ? ringPx : 0)));
  const dx = ((minX + maxX) / 2 - at.x) * scale;
  const dy = (maxY - at.y) * scale + r + t.nameGapPx + t.captionPx / 2;
  return {
    id: first, role: "orphans", text, font: f, dx, dy, align: "center",
    box: { minX: dx - w / 2 - t.namePadPx, maxX: dx + w / 2 + t.namePadPx, minY: dy - t.captionPx / 2 - t.namePadPx, maxY: dy + t.captionPx / 2 + t.namePadPx },
  };
}
