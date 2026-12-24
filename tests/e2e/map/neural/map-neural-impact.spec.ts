import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { parseFrontmatter } from "../../../../scripts/lib/frontmatter-codec.mjs";
import { waitForMapStill, waitFrames } from "../../settle";
import { idOf, openNeural, probe } from "./neural-dogfood";

/**
 * A selection in Neural lights what a change to it reaches, read on the dogfood vault: the spec
 * computes the impact from the vault files and compares it with what the painter lit.
 */

/** Captures for a person to judge, written only when asked for. */
const CAPTURE_DIR = process.env.MAP_NEURAL_IMPACT_CAPTURE_DIR ?? null;

function relationsOf(files: Record<string, string>) {
  const kindOf = new Map<string, string>();
  const dependsOn = new Map<string, string[]>();
  for (const text of Object.values(files)) {
    const data = parseFrontmatter(text).frontmatter;
    if (typeof data.slug !== "string" || typeof data.kind !== "string") continue;
    kindOf.set(data.slug, data.kind);
    const refs = [data.dependencies, data.depends_on].flatMap((list) => (Array.isArray(list) ? list : []));
    dependsOn.set(data.slug, refs.filter((ref): ref is string => typeof ref === "string"));
  }
  return { kindOf, dependsOn };
}

/** The subject's own dependencies, and every concept that depends on it with its fewest hops. */
function impactFromFiles(files: Record<string, string>, slug: string) {
  const { kindOf, dependsOn } = relationsOf(files);
  const dependents = new Map<string, string[]>();
  for (const [from, refs] of dependsOn) {
    for (const ref of refs) if (kindOf.has(ref) && ref !== from) dependents.set(ref, [...(dependents.get(ref) ?? []), from]);
  }
  const distance = new Map<string, number>([[slug, 0]]);
  const queue = [slug];
  for (let head = 0; head < queue.length; head += 1) {
    for (const next of dependents.get(queue[head]!) ?? []) {
      if (distance.has(next)) continue;
      distance.set(next, distance.get(queue[head]!)! + 1);
      queue.push(next);
    }
  }
  const id = (s: string) => idOf(kindOf.get(s)!, s);
  // The subject's own needs at hop 0, and each dependency whose target is at distance d and source at d + 1.
  const axons = new Set<string>();
  for (const [from, refs] of dependsOn) {
    for (const ref of refs) {
      if (!kindOf.has(ref) || ref === from) continue;
      const hop = from === slug ? 0 : distance.get(ref) !== undefined && distance.get(from) === distance.get(ref)! + 1 ? distance.get(from)! : -1;
      if (hop >= 0) axons.add(`${id(from)}>${id(ref)}@${hop}`);
    }
  }
  distance.delete(slug);
  return {
    axons: [...axons].sort(),
    needs: (dependsOn.get(slug) ?? []).filter((ref) => kindOf.has(ref)).map(id).sort(),
    impact: Object.fromEntries([...distance].map(([s, d]) => [id(s), d])),
  };
}

/**
 * A whole page pixel on the subject's drawn cell that the map's own picking gives to the subject, with the
 * most room to any point it gives another concept: in the cloud a nearer cell may cover the subject's centre.
 */
async function aimAt(page: Page, id: string) {
  const cell = (await probe(page, (p) => p.nodes())).find((n) => n.id === id);
  if (!cell || cell.hidden) return null;
  return page.evaluate(({ id, x, y, r }) => {
    const map = (window as unknown as { __atlasMap: { nodeAt(x: number, y: number): string | null } }).__atlasMap;
    const canvas = document.querySelector('[data-testid="ontology-map-canvas"]')!.getBoundingClientRect();
    const others: { x: number; y: number }[] = [];
    for (let dx = -r; dx <= r; dx += 0.25) {
      for (let dy = -r; dy <= r; dy += 0.25) {
        if (Math.hypot(dx, dy) <= r && map.nodeAt(x + dx, y + dy) !== id) others.push({ x: x + dx, y: y + dy });
      }
    }
    let best: { x: number; y: number; room: number } | null = null;
    for (let px = Math.ceil(canvas.x + x - r); px <= canvas.x + x + r; px += 1) {
      for (let py = Math.ceil(canvas.y + y - r); py <= canvas.y + y + r; py += 1) {
        const cx = px - canvas.x;
        const cy = py - canvas.y;
        if (Math.hypot(cx - x, cy - y) > r || map.nodeAt(cx, cy) !== id) continue;
        let room = r - Math.hypot(cx - x, cy - y);
        for (const other of others) room = Math.min(room, Math.hypot(other.x - cx, other.y - cy));
        if (best === null || room > best.room) best = { x: px, y: py, room };
      }
    }
    return best;
  }, { id, x: cell.x, y: cell.y, r: cell.radius });
}

async function subjectOnCanvas(page: Page, id: string) {
  const aim = await aimAt(page, id);
  expect(aim, `a nearer cell covers all of ${id}, or it is not drawn`).not.toBeNull();
  return { x: aim!.x, y: aim!.y };
}

/** Pixels around the pointer that must belong to the subject, so that a rounded move still meets it. */
const ROOM_TO_POINT = 2;

/**
 * Opens Neural and takes the first concept, by name, whose dependents reach at least three distances and
 * whose cell the pointer can reach. The vault grows, so which cells stand free is not known beforehand.
 */
async function openWithSubject(page: Page) {
  const { vault, legend } = await openNeural(page);
  await page.mouse.move(2, 2);
  await waitForMapStill(page, { what: "camera" });
  const { kindOf } = relationsOf(vault.files);
  for (const slug of [...kindOf.keys()].sort()) {
    const expected = impactFromFiles(vault.files, slug);
    if (Math.max(0, ...Object.values(expected.impact)) < 3) continue;
    const id = idOf(kindOf.get(slug)!, slug);
    if (((await aimAt(page, id))?.room ?? 0) >= ROOM_TO_POINT) return { legend, id, expected };
  }
  throw new Error("no concept whose impact reaches three distances stands free on the map");
}

/** The idle gate's last awake frame, in the page's clock. */
const lastAwake = (page: Page) => probe(page, (p) => p.idleDebug().lastActive?.t ?? 0);

/** Selects the subject with the pointer, takes the pointer off the canvas, and waits for its spread to end. */
async function selectAndSpread(page: Page, id: string) {
  await page.mouse.move(2, 2);
  await waitForMapStill(page, { what: "camera" });
  const at = await subjectOnCanvas(page, id);
  await page.mouse.click(at.x, at.y);
  await expect(page.getByTestId("map-detail-panel")).toHaveAttribute("data-selected-node-id", id);
  // The rail takes the pointer off the canvas without a hover of its own.
  await page.getByTestId("app-nav-rail-item-workStatus").hover();
  await expect
    .poll(() => probe(page, (p) => { const lit = p.dome()!.neural; return lit.selected && lit.spread >= lit.hops; }), { timeout: 15_000 })
    .toBe(true);
}

async function expectMapRests(page: Page, what: string) {
  let previous = -1;
  await expect
    .poll(async () => {
      const now = await lastAwake(page);
      const still = now === previous;
      previous = now;
      return still;
    }, { message: `the map kept drawing after ${what}`, timeout: 15_000 })
    .toBe(true);
  const quietFrom = await lastAwake(page);
  // One second of the page's clock, in which a resting map records no awake frame.
  await page.clock.runFor(1_000);
  expect(await lastAwake(page), `the map woke again after ${what}`).toBe(quietFrom);
}

/** A point on a drawn axon the pointer would pick, clear of cells and chrome, and the axon's normal there. */
function axonCrossing(page: Page) {
  return probe(page, (p) => {
    const map = p as unknown as {
      edges(): { sourceId: string; targetId: string; visible: boolean; ax: number; ay: number; bx: number; by: number; controlX: number; controlY: number }[];
      edgeAt(x: number, y: number): { sourceId: string; targetId: string } | null;
      nodeAt(x: number, y: number): unknown;
    };
    const canvas = document.querySelector('[data-testid="ontology-map-canvas"]')!.getBoundingClientRect();
    for (const edge of map.edges().filter((e) => e.visible)) {
      for (const t of [0.5, 0.4, 0.6, 0.3, 0.7]) {
        const x = (1 - t) ** 2 * edge.ax + 2 * (1 - t) * t * edge.controlX + t * t * edge.bx;
        const y = (1 - t) ** 2 * edge.ay + 2 * (1 - t) * t * edge.controlY + t * t * edge.by;
        const tx = 2 * (1 - t) * (edge.controlX - edge.ax) + 2 * t * (edge.bx - edge.controlX);
        const ty = 2 * (1 - t) * (edge.controlY - edge.ay) + 2 * t * (edge.by - edge.controlY);
        const len = Math.hypot(tx, ty) || 1;
        const hit = map.edgeAt(x, y);
        const clear = [-16, 0, 16, 32].every((d) => {
          const px = x - (ty / len) * d;
          const py = y + (tx / len) * d;
          return map.nodeAt(px, py) === null &&
            document.elementFromPoint(canvas.x + px, canvas.y + py)?.getAttribute("data-testid") === "ontology-map-canvas";
        });
        if (hit?.sourceId === edge.sourceId && hit.targetId === edge.targetId && clear) {
          return { x: canvas.x + x, y: canvas.y + y, nx: -ty / len, ny: tx / len };
        }
      }
    }
    return null;
  });
}

test.describe("Neural's impact on the dogfood vault", () => {
  test.setTimeout(180_000);

  test("selecting a concept lights everything that depends on it, by distance, then rests", async ({ page }) => {
    await page.clock.install();
    const { legend, id, expected } = await openWithSubject(page);
    const size = Object.keys(expected.impact).length;

    await selectAndSpread(page, id);
    const lit = (await probe(page, (p) => p.dome()!.neural));
    expect(lit.focusId).toBe(id);
    expect(lit.impact).toEqual(expected.impact);
    expect(lit.needs).toEqual(expected.needs);
    expect([...new Set(lit.axons.map((a) => `${a.sourceId}>${a.targetId}@${a.hop}`))].sort(), "the lit axons are not the impact's hops").toEqual(expected.axons);
    expect(lit.liftedCells, "an impact cell was still under the veil after the spread").toBe(size);
    expect(lit.plateFacts).toContain(`영향 범위 ${size}`);
    await expect(legend.getByTestId("topology-neural-legend-indirect")).toBeVisible();

    await expectMapRests(page, "the spread arrived");
    if (CAPTURE_DIR) {
      mkdirSync(CAPTURE_DIR, { recursive: true });
      await page.screenshot({ path: path.join(CAPTURE_DIR, "impact-e2e.png") });
    }
  });

  test("pointing across an axon and off it does not replay a selection's spread", async ({ page }) => {
    await page.clock.install();
    const { id } = await openWithSubject(page);
    await selectAndSpread(page, id);
    const crossing = await axonCrossing(page);
    expect(crossing, "no axon on screen is clear enough to point at").not.toBeNull();
    const { x, y, nx, ny } = crossing!;

    // Every frame from here on: the selection's lowest share of its spread, and whether a relation lit.
    await page.evaluate(() => {
      const host = window as unknown as { __spreadLow: number; __relationLit: boolean; __sampling: boolean;
        __atlasMap: { dome(): { neural: { focusId: string | null; selected: boolean; needs: string[]; spread: number; hops: number } } | null } };
      host.__spreadLow = Infinity;
      host.__relationLit = false;
      host.__sampling = true;
      const sample = () => {
        const lit = host.__atlasMap.dome()?.neural;
        if (lit?.selected) host.__spreadLow = Math.min(host.__spreadLow, lit.spread / lit.hops);
        if (lit && lit.focusId === null && lit.needs.length > 0) host.__relationLit = true;
        if (host.__sampling) requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    });
    for (const d of [-14, -7, -3, 0, 3, 7, 14, 32]) {
      await page.mouse.move(x + nx * d, y + ny * d);
      // A step a few frames long, so each pointer position is drawn.
      await waitFrames(page, 4);
    }
    await page.getByTestId("app-nav-rail-item-workStatus").hover();
    // Longer than a whole spread on the page's clock, so a replay would be sampled while it runs.
    await page.clock.runFor(1_500);
    const sampled = await page.evaluate(() => {
      const host = window as unknown as { __spreadLow: number; __relationLit: boolean; __sampling: boolean };
      host.__sampling = false;
      return { low: host.__spreadLow, relationLit: host.__relationLit };
    });
    expect(sampled.relationLit, "the pointer never lit the axon it crossed").toBe(true);
    expect(sampled.low, "the selection's spread fell below its whole after the pointer left an axon").toBeGreaterThanOrEqual(1);
    await expectMapRests(page, "the pointer left the axon");
  });

  test("pointing at the same concept without selecting it lights only its direct ends", async ({ page }) => {
    await page.clock.install();
    const { legend, id, expected } = await openWithSubject(page);
    const direct = Object.entries(expected.impact).filter(([, d]) => d === 1).map(([end]) => end).sort();

    const at = await subjectOnCanvas(page, id);
    await page.mouse.move(at.x, at.y);
    await expect.poll(() => probe(page, (p) => p.dome()!.neural.focusId), { timeout: 15_000 }).toBe(id);
    const lit = await probe(page, (p) => p.dome()!.neural);
    expect(lit.selected).toBe(false);
    expect(lit.impact).toBeNull();
    expect(lit.usedBy).toEqual(direct);
    expect(lit.needs).toEqual(expected.needs);
    expect(lit.plateFacts).not.toContain("영향 범위");
    await expect(legend.getByTestId("topology-neural-legend-indirect")).toHaveCount(0);
  });
});
