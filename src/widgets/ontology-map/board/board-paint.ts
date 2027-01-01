import { hexGutter } from "../model/board/face/hex-bands";
import type { HexTextLine } from "../model/board/face/hex-tile-text";
import type { HexBoardLayout, HexTile } from "../model/board/hex-board-shapes";
import { SQRT3 } from "../model/board/hex-grid";
import { type HexDrawRoute, type HexDrawState, type HexFrameStats, type HexTextBox } from "../render/hex-board";
import type { HexBoardTokens } from "../tokens/read-hex-board-tokens";
import { edges, face, FRONT_SIDES, notch, prismPolygons, smooth, startDot, stubHead, wall, type PaintedFace } from "./board-geometry";
import { drawReliefFloors } from "./board-relief-floors";
import { drawFloors, drawPlate, drawSlabs, TileRects, type PlatePart } from "./board-plates";
import { arrivalOf, BOARD_ARRIVAL, isSlabBand, lowerBound, SLAB_BELOW, type BoardScene } from "./board-scene";
import { RELIEF_PITCH_REST } from "./relief-projection";
import { BARE_NUMBER_PX, checkFirstPlace, checkFirstReach, countsUnderCheckFirst, halfWidestCount } from "./check-first-place";
import { drawCheckFirst, drawLines, drawNumber, lineSets, placeLinesWithNumber } from "./board-text";
import { trustOf } from "../model/board/trust-board";
import { cssOf, hatch, mix, PROJECT_INNER_RING_ALPHA, rgbOf, solid, tileMaterial, tone, trustRim, WHITE } from "./board-tones";

export interface BoardPose {
  pitch: number;
  pivotY: number;
  rise?: ((id: string) => number) | null;
  record?: PaintedFace[] | null;
}

export interface BoardFrameStats extends HexFrameStats {
  pitch: number;
  drawnTiles: number;
  slabs: boolean;
  numbers: number;
}


export function drawBoard(
  ctx: CanvasRenderingContext2D,
  layout: HexBoardLayout,
  state: HexDrawState,
  T: HexBoardTokens,
  scene: BoardScene,
  pose: BoardPose,
): { stats: BoardFrameStats; textBoxes: HexTextBox[]; plateBoxes: HexTextBox[] } {
  const { R, ox, oy, band, lit, dimT, width, height } = state;
  const c = Math.cos(pose.pitch);
  const s = Math.sin(pose.pitch);
  const light = Math.max(0, Math.min(1, pose.pitch / RELIEF_PITCH_REST));
  const pivot = pose.pivotY;
  const RI = R - hexGutter(R);
  const APO = (R * SQRT3) / 2;
  const FAPO = (RI * SQRT3) / 2;
  const sx = (u: number) => ox + u * R;
  const groundY = (uy: number) => pivot + (oy + uy * R - pivot) * c;
  const unitY = (py: number) => ((py - pivot) / c + pivot - oy) / R;
  const at = (t: HexTile) => ({ x: sx(t.x), y: groundY(t.y) });
  const lift = (t: HexTile) => (scene.heightShare.get(t.id) ?? 0) * R * s * (pose.rise ? pose.rise(t.id) : 1);
  const counts = light > 0 ? scene.metric : null;
  const numberAlpha = Math.min(1, light * 1.5);
  const ground = rgbOf(T.ground);
  const accent = solid(T.accent, ground);
  const slabs = isSlabBand(band, R);
  const stats: BoardFrameStats = {
    band,
    R,
    tiles: layout.tiles.length,
    names: 0,
    spills: 0,
    routes: 0,
    checkFirst: 0,
    plates: 0,
    dimT,
    focus: state.selectedId,
    offset: [Math.round(ox), Math.round(oy)],
    arrived: state.arrivalMs == null,
    arrivalMs: state.arrivalMs == null ? null : Math.round(state.arrivalMs),
    pitch: +pose.pitch.toFixed(4),
    drawnTiles: 0,
    slabs,
    numbers: 0,
  };
  const textBoxes: HexTextBox[] = [];
  const plateBoxes: HexTextBox[] = [];
  const rects = new TileRects();
  const restAlpha = state.staleOnly ? T.dimFarAlpha : T.dimAlpha;
  const alphaOf = (t: HexTile) => (!lit || lit.has(t.id) ? 1 : 1 - dimT * (1 - (t.kind === "domain" ? 0.8 : restAlpha)));
  const isDimmed = (id: string) => lit != null && !lit.has(id) && dimT > 0.5;
  const maxRing = layout.tiles.reduce((m, t) => Math.max(m, t.ring), 0);
  const tilesDoneAt = state.reducedMotion ? 0 : maxRing * BOARD_ARRIVAL.ringStaggerMs + BOARD_ARRIVAL.tileMs;
  const routesAlpha = state.arrivalMs == null ? 1 : Math.max(0, Math.min(1, (state.arrivalMs - tilesDoneAt) / BOARD_ARRIVAL.routesMs));
  const deps = state.routes;
  const hoverOnly = !state.selectedId && !!state.hoverId;
  const routeWidth = (r: HexDrawRoute) => (hoverOnly ? 1.4 : r.role === "need-inside" ? 1.2 : 1.7);
  const routeAlpha = (r: HexDrawRoute) => (r.role === "need-inside" ? 0.6 : 0.95) * Math.max(dimT, hoverOnly ? 1 : 0);
  const screen = (r: HexDrawRoute) => r.points.map((p) => ({ x: sx(p.x), y: groundY(p.y) }));

  ctx.save();
  ctx.fillStyle = T.ground;
  ctx.fillRect(0, 0, width, height);

  const px0 = layout.project ? sx(layout.project.x) : sx((layout.bounds.minX + layout.bounds.maxX) / 2);
  const py0 = groundY(layout.project ? layout.project.y : (layout.bounds.minY + layout.bounds.maxY) / 2);
  const glowR = Math.max(layout.bounds.maxX - layout.bounds.minX, layout.bounds.maxY - layout.bounds.minY) * R * 0.62;
  ctx.save();
  ctx.translate(px0, py0);
  ctx.scale(1, 0.8 * c);
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, glowR);
  glow.addColorStop(0, T.glow);
  glow.addColorStop(1, "transparent");
  ctx.fillStyle = glow;
  ctx.fillRect(-glowR, -glowR, glowR * 2, glowR * 2);
  ctx.restore();

  const plateTone = mix(solid(T.plate, ground), solid(T.plate, ground, 2.6), light);
  const plateStrokeCss = cssOf(solid(T.plateStroke, plateTone, 1 + light * 0.6));

  const strokeRoute = (pts: { x: number; y: number }[], color: string, w: number) => {
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    smooth(ctx, pts, R);
    ctx.strokeStyle = T.canvas;
    ctx.lineWidth = w + 3;
    ctx.stroke();
    smooth(ctx, pts, R);
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.stroke();
  };
  const head = (route: HexDrawRoute, pts: { x: number; y: number }[], color: string) => {
    const target = layout.byId.get(route.targetId);
    if (!target) return;
    if (route.stub) stubHead(ctx, pts.at(-1)!, at(target), R, color);
    else notch(ctx, pts.at(-1)!, at(target), R, RI, color, T.canvas);
  };
  const drawHeads = () => {
    for (const route of deps) {
      const pts = screen(route);
      const color = route.role === "use" ? T.usedBy : T.accent;
      ctx.globalAlpha = routeAlpha(route);
      startDot(ctx, pts[0]!, routeWidth(route) + 1.2, color, T.canvas);
      head(route, pts, color);
    }
    ctx.globalAlpha = 1;
  };
  const plateAlpha = (id: string) => (lit && !lit.has(id) ? 1 - dimT * 0.4 : 1) * routesAlpha;
  /** Every region's name and facts, or `only` the names their own tiles have no room for. */
  const drawPlates = (only?: ReadonlySet<string>) => {
    const p = layout.project;
    if (p && (!only || only.has(p.id))) {
      const y = groundY(p.y);
      drawPlate(ctx, T, { id: p.id, name: p.name, parts: [], cx: sx(p.x), top: y - APO * c, bottom: y + APO * c, alpha: plateAlpha(p.id) }, rects, plateBoxes, plateStrokeCss, state.inView);
    }
    for (const region of scene.regions) {
      const d = layout.byId.get(region.domainId);
      if (!d || (only && !only.has(d.id))) continue;
      const lift = (scene.regionShare.get(region.domainId) ?? 0) * Math.max(1, layout.reg) * R * s * (slabs ? 1 : 0);
      const facts = state.plateFacts.get(d.id);
      const n = counts?.region.get(d.id);
      const height: PlatePart[] = n == null ? [] : [{ mark: "height", text: String(n), keep: true }];
      const parts = only ? [] : facts ? [...height, facts.toReview ? { mark: "review" as const, text: `${facts.toReview}/${facts.capabilities}` } : { text: facts.capabilities }] : height;
      drawPlate(
        ctx,
        T,
        { id: d.id, name: d.name, parts, cx: sx(region.cx), top: groundY(region.minY) - APO * c - lift, bottom: groundY(region.maxY) + APO * c, alpha: plateAlpha(d.id) },
        rects,
        plateBoxes,
        plateStrokeCss,
        state.inView,
      );
    }
    stats.plates = plateBoxes.length;
  };

  const frame = { sx, groundY, unitY, c, s, light, RI, rise: pose.rise ?? null, plateTone, accent, plateStrokeCss, glow: { x: px0, y: py0, r: glowR } };
  if (slabs) {
    stats.drawnTiles += drawSlabs(ctx, layout, state, T, scene, frame, rects);
  } else {
    drawFloors(ctx, layout, state, T, scene, frame);
  }

  const lo = slabs ? 0 : lowerBound(scene.orderY, unitY(-2 * R - FAPO * c));
  const hi = slabs ? 0 : lowerBound(scene.orderY, unitY(height + 2 * R + scene.maxHeightShare * R * s) + 1e-9);
  const visible = (t: HexTile) => {
    const p = at(t);
    return p.x >= -R && p.x <= width + R && p.y >= -R - scene.maxHeightShare * R * s && p.y <= height + R;
  };
  const halo = (t: HexTile, color: string, alpha: number, blur: number, grow: number) => {
    const p = at(t);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.shadowColor = color;
    ctx.shadowBlur = blur;
    ctx.fillStyle = color;
    ctx.beginPath();
    face(ctx, p.x, p.y - lift(t), RI + grow, c);
    ctx.fill();
    ctx.restore();
  };
  if (!slabs) {
    if (state.staleOnly && dimT > 0) {
      for (const t of layout.capabilities) if (trustOf(state.trust, t) === "changed" && visible(t)) halo(t, T.stale, 0.22 * dimT, 16, 2);
    }
    const hov = state.hoverId && state.hoverId !== state.selectedId ? layout.byId.get(state.hoverId) : undefined;
    if (hov) halo(hov, T.indigo, 0.35, 14, 2);
    const sel = state.selectedId ? layout.byId.get(state.selectedId) : undefined;
    if (pose.pitch === 0 && sel?.kind === "capability") halo(sel, T.indigo, 0.55, 20, 4);
  }
  const usedBy = new Set<string>();
  for (const route of deps) {
    ctx.globalAlpha = routeAlpha(route);
    strokeRoute(screen(route), route.role === "use" ? T.usedBy : T.accent, routeWidth(route));
    if (route.role === "use") usedBy.add(route.sourceId);
    stats.routes += 1;
  }
  ctx.globalAlpha = 1;

  const names = band === "names";
  // Below the names band a choice still names what it lights, wherever the name fits its tile.
  const namedByChoice = (id: string) => band === "tiles" && state.selectedId != null && lit != null && lit.has(id);
  /** A region is told by its domain's name, so that and the project's stand before every name fits. */
  const namesItsRegion = (kind: string) => band === "tiles" && (kind === "domain" || kind === "project");
  const room = c >= 1 ? Infinity : FAPO * c - 2;
  const rimLit = tone(T, `rim-lit|${Math.round(light * 16)}`, () => cssOf(mix(solid(T.rim, ground), accent, 0.45 * light)));
  const staleRim = tone(T, `stale-rim|${Math.round(light * 16)}`, () => cssOf(mix(solid(T.stale, ground), WHITE, 0.18 * light)));
  const ring = (x: number, y: number, r: number, color: string, w: number, alpha: number) => {
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.beginPath();
    face(ctx, x, y, r, c);
    ctx.stroke();
  };
  const namedOutside = new Set<string>();
  const tiles: HexTile[] = [];
  for (let i = lo; i < hi; i += 1) tiles.push(scene.order[i]!);
  if (slabs && layout.project) tiles.push(layout.project);
  const halfCount = halfWidestCount(scene.metric?.capabilityMax ?? 0, state.measure);
  const orderAt = checkFirstPlace(R, c, halfCount);
  const ordering = [...state.checkFirst.keys()].flatMap((id) => layout.byId.get(id) ?? []);
  const unwritten = countsUnderCheckFirst(R, c, halfCount, counts ? ordering : [], tiles, (t) => ({ x: sx(t.x), y: groundY(t.y) - lift(t) }));
  const floors = band === "regions" && !slabs && s > 0 && !pose.rise && state.arrivalMs == null && typeof Path2D !== "undefined";
  if (floors)
    stats.drawnTiles += drawReliefFloors(ctx, scene, lo, hi, state, T, { pivot, lift, alphaOf, isDimmed, usedBy, c, RI, FAPO, light, rimLit, staleRim, counts: counts?.capability ?? null, numberAlpha, unwritten, record: pose.record }, rects);
  for (const t of floors ? [] : tiles) {
    const x = sx(t.x);
    if (x < -R || x > width + R) continue;
    const arrival = arrivalOf(t.ring, state.arrivalMs, state.reducedMotion);
    if (arrival.a <= 0.001) continue;
    const trust = trustOf(state.trust, t);
    const isSel = t.id === state.selectedId;
    const isHov = t.id === state.hoverId || t.id === state.focusId;
    const h = lift(t);
    const yb = groundY(t.y) + arrival.dy;
    const yt = yb - h;
    if (yt - FAPO * c > height + 2 || yb + FAPO * c < -2) continue;
    const ri = RI * arrival.s;
    const alpha = alphaOf(t) * arrival.a;
    const m = tileMaterial(T, t.kind, trust, isSel, isHov, light);
    ctx.globalAlpha = alpha;
    if (isSel && t.kind === "capability" && pose.pitch !== 0) {
      ctx.save();
      ctx.globalAlpha = alpha * 0.55;
      ctx.shadowColor = T.indigo;
      ctx.shadowBlur = 20;
      ctx.fillStyle = T.indigo;
      ctx.beginPath();
      face(ctx, x, yt, ri + 4, c);
      ctx.fill();
      ctx.restore();
    }
    if (h > 0.3) {
      for (const k of FRONT_SIDES) {
        ctx.beginPath();
        wall(ctx, x, yt, yb, ri, c, k);
        ctx.fillStyle = m.walls[k]!;
        ctx.fill();
      }
    } else {
      const depth = t.kind === "project" ? 6 : t.kind === "domain" ? 5 : 3;
      const d = (R >= 28 ? depth : depth * 0.5) * (1 - light) * arrival.s;
      if (d > 0.2) {
        ctx.beginPath();
        face(ctx, x + d * 0.5, yb + d, ri, c);
        ctx.fillStyle = T.riser;
        ctx.fill();
      }
    }
    ctx.beginPath();
    face(ctx, x, yt, ri, c);
    ctx.fillStyle = trust === "unchecked" && !isSel ? hatch(ctx, m.topCss, T.hatch) : m.topCss;
    ctx.fill();
    ctx.lineWidth = R >= 28 ? 1.4 : 0.8;
    ctx.beginPath();
    edges(ctx, x, yt, ri - 1.2, c, 2, 3);
    ctx.strokeStyle = m.bevelLight;
    ctx.stroke();
    ctx.beginPath();
    edges(ctx, x, yt, ri - 1.2, c, 5, 3);
    ctx.strokeStyle = m.bevelShade;
    ctx.stroke();
    let rim = rimLit;
    let rimW = 1;
    let rimAlpha = 1;
    let dash: number[] = [];
    if (t.kind === "domain") {
      rim = state.focusRegion === t.id ? T.rimSelected : T.rimDomain;
      rimW = state.focusRegion === t.id ? 2 : 1.5;
    } else if (t.kind === "project") {
      rim = T.rimDomain;
      rimW = 1.4;
    } else if (isSel) {
      rim = T.rimSelected;
      rimW = 2;
    } else if (isHov) {
      rim = T.indigoBright;
      rimW = 2;
    } else {
      const resting = trustRim(T, trust, state.checkFirst.has(t.id), rimLit);
      rim = trust === "changed" ? staleRim : resting.color;
      rimW = resting.width + (trust === "changed" ? 0.4 * light : 0);
      rimAlpha = resting.alpha;
      if (resting.dashed) dash = R >= 28 ? [4, 3] : [2, 2];
    }
    ctx.setLineDash(dash);
    ctx.lineJoin = "round";
    ring(x, yt, ri, rim, rimW, alpha * rimAlpha);
    ctx.setLineDash([]);
    if (R >= 20 && t.kind === "domain") ring(x, yt, ri - 5, T.rimDomain, 1, alpha * 0.35);
    if (R >= 20 && t.kind === "project") ring(x, yt, ri - 6, T.rimDomain, 1, alpha * PROJECT_INNER_RING_ALPHA);
    if ((isSel || isHov) && trust === "changed") ring(x, yt, ri - 4, T.stale, 1.2, alpha * 0.9);
    if (usedBy.has(t.id)) ring(x, yt, ri - 3.5, T.usedBy, 1.4, 0.8 * dimT);
    const count = t.kind === "capability" ? counts?.capability.get(t.id) : undefined;
    const dimmed = isDimmed(t.id);
    ctx.globalAlpha = arrival.a * numberAlpha;
    const named = names || namesItsRegion(t.kind) || namedByChoice(t.id);
    const ordered = state.checkFirst.has(t.id);
    /** Under the order number astride the tile's top edge, which is drawn over the ends of a wide name. */
    const clearTop = ordered && room < Infinity ? checkFirstReach(R) - FAPO * c : -room;
    const placed = named ? placeLinesWithNumber(lineSets(layout, t, R, state), room, count != null, clearTop) : null;
    if (placed && !placed.lines && t.kind !== "capability") namedOutside.add(t.id);
    if (names && !placed?.lines) stats.spills += 1;
    if (placed?.lines) {
      const { lines, numberAt } = placed;
      if (count != null && numberAt != null) {
        drawNumber(ctx, count, x, yt + numberAt, dimmed ? T.inkDim : T.inkHi);
        stats.numbers += 1;
      }
      if (lines.length) {
        const strong = isSel || t.id === state.hoverId || (lit != null && lit.has(t.id));
        const inkOf = (line: HexTextLine) => {
          if (t.kind === "project") return line.role === "meta" ? T.inkMeta : dimmed ? T.ink : T.inkHi;
          if (t.kind === "domain") {
            if (line.role !== "meta") return dimmed ? T.ink : T.inkHi;
            return line.tone === "stale" && (state.staleByDomain?.get(t.id) ?? 0) > 0 ? T.staleInk : T.inkMeta;
          }
          if (line.role === "mono") return T.staleInk;
          return dimmed ? T.inkDim : strong ? T.inkHi : T.ink;
        };
        ctx.globalAlpha = arrival.a;
        textBoxes.push(drawLines(ctx, t.id, lines, x, yt, inkOf, state.measure));
        stats.names += 1;
      }
    } else if (count != null && R >= SLAB_BELOW && !unwritten.has(t.id)) {
      drawNumber(ctx, count, x, yt + BARE_NUMBER_PX, dimmed ? T.inkDim : T.inkHi);
      stats.numbers += 1;
    }
    if (pose.record) pose.record.push({ id: t.id, ...prismPolygons(x, yt, yb, ri, c, h > 0.3) });
    rects.add({ x0: x - RI, x1: x + RI, y0: yt - FAPO * c, y1: yb + FAPO * c });
    stats.drawnTiles += 1;
  }
  ctx.globalAlpha = 1;

  if (state.staleOnly && state.sweep != null && state.sweep < 1) {
    ctx.save();
    ctx.beginPath();
    for (const t of tiles) if (trustOf(state.trust, t) === "changed") face(ctx, sx(t.x), groundY(t.y) - lift(t), RI, c);
    ctx.clip();
    const span = width * 0.6;
    const cx = -span + state.sweep * (width + 2 * span);
    const g = ctx.createLinearGradient(cx - span / 2, 0, cx + span / 2, span * 0.35);
    g.addColorStop(0, "transparent");
    g.addColorStop(0.5, T.stale);
    g.addColorStop(1, "transparent");
    ctx.globalAlpha = 0.2;
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  drawHeads();
  for (const [id, rank] of state.checkFirst) {
    const t = layout.byId.get(id);
    if (!t || !visible(t)) continue;
    const arrival = arrivalOf(t.ring, state.arrivalMs, state.reducedMotion);
    ctx.globalAlpha = alphaOf(t) * arrival.a;
    const edge = { x: sx(t.x) + orderAt.dx, y: groundY(t.y) + arrival.dy - lift(t) + orderAt.dy };
    drawCheckFirst(ctx, rank, edge.x, edge.y, R, T);
    const r = checkFirstReach(R);
    rects.add({ x0: edge.x - r, x1: edge.x + r, y0: edge.y - r, y1: edge.y + r });
    stats.checkFirst += 1;
  }
  ctx.globalAlpha = 1;
  if (band === "regions") drawPlates();
  else if (namedOutside.size > 0) drawPlates(namedOutside);
  ctx.restore();
  return { stats, textBoxes, plateBoxes };
}
