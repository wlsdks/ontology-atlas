import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { installDesktopRailRuntime, type DesktopRuntimeOptions } from "../../desktop-rail-arrival-harness";
import { dogfoodEvidenceVault, syntheticVault } from "../../hex-board-vaults";
import topology from "../../../../messages/ko/topology.json" with { type: 'json' };

/**
 * Opens the dogfood vault (`docs/ontology`) through the installed-app runtime, with the Git
 * walk answered from the dates `dogfoodEvidenceVault` gives. Captures go to `HEX_BOARD_CAPTURE_DIR`.
 */

/** Few enough that a 1512 px window names every tile and a 1040 px one still draws tiles; with more the board zooms out, by its own rule. */
const NAMED_CAPABILITIES = 28;

const CAPTURE_DIR = process.env.HEX_BOARD_CAPTURE_DIR ?? null;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

async function readBoard(page: Page) {
  return page.evaluate(() => {
    const root = document.querySelector<HTMLElement>('[data-testid="hex-board-map"]');
    const nums = (value: string | undefined) => (value ? value.split(",").map(Number) : null);
    const tiles = [...document.querySelectorAll<HTMLElement>("[data-hex-id]")].map((el) => {
      const lb = nums(el.dataset.labelBox);
      const pb = nums(el.dataset.plateBox);
      const mark = nums(el.dataset.mark)!;
      return {
        id: el.dataset.hexId!,
        kind: el.dataset.hexKind!,
        domain: el.dataset.hexDomain ?? "",
        cell: el.dataset.hexCell!,
        name: el.textContent ?? "",
        evidence: el.dataset.evidence ?? "",
        trust: el.dataset.trust ?? "",
        checkFirst: el.dataset.checkFirst ? Number(el.dataset.checkFirst) : null,
        dependents: Number(el.dataset.dependents ?? 0),
        pressed: el.getAttribute("aria-pressed") === "true",
        label: lb ? { x: lb[0]!, y: lb[1]!, w: lb[2]!, h: lb[3]! } : null,
        plate: pb ? { x: pb[0]!, y: pb[1]!, w: pb[2]!, h: pb[3]! } : null,
        mark: { x: mark[0]!, y: mark[1]!, r: mark[2]! },
      };
    });
    const canvas = root?.querySelector("canvas");
    const r = canvas?.getBoundingClientRect();
    return {
      ready: root?.dataset.hexReady ?? null,
      band: root?.dataset.hexBand ?? null,
      R: Number(root?.dataset.hexR ?? 0),
      namesFrom: Number(root?.dataset.hexNamesFrom ?? 0),
      room: root?.dataset.hexRoom ?? null,
      drivers: root?.dataset.hexNamesDrivers ?? null,
      stale: root?.dataset.hexStale ?? null,
      evidence: root?.dataset.hexEvidence ?? null,
      trust: (root?.dataset.hexTrust ?? "0,0,0").split(",").map(Number) as [number, number, number],
      frame: JSON.parse(canvas?.dataset.frame ?? "{}") as Record<string, unknown>,
      canvas: r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null,
      tiles,
    };
  });
}

const count = (message: string, n: number) => message.replace("{count}", String(n));

/** The legend's counts, as the board drew them; a state no tile is in has no entry. */
async function expectTally(page: Page, matches: number, changed: number, unchecked: number) {
  const said = async (state: string, n: number, words: string) => {
    if (n === 0) await expect(page.getByTestId(`hex-board-legend-${state}`)).toHaveCount(0);
    else await expect(page.getByTestId(`hex-board-legend-${state}`)).toHaveText(words);
  };
  await said("matches", matches, count(topology.hexBoard.legendMatches, matches));
  // The capabilities to review are a part of what the toolbar counts, and the legend says of how many.
  const line = page.getByTestId("topology-recheck-line");
  const total = (await line.getAttribute("data-recheck-state")) === "due" ? Number(await line.getAttribute("data-recheck-total")) : 0;
  await said("changed", Math.max(changed, total),
    total > changed ? count(topology.hexBoard.legendChangedPart.replace("{total}", String(total)), changed) : count(topology.hexBoard.legendChanged, changed),
  );
  await said("unchecked", unchecked, count(topology.hexBoard.legendUnchecked, unchecked));
}

const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** The View menu no longer offers Hex, so the board opens from a stored choice, seeded once per tab. */
async function openHexBoard(page: Page, files: Record<string, string>, gitPathChanges?: DesktopRuntimeOptions["gitPathChanges"]) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    if (sessionStorage.getItem("hex-seeded")) return;
    sessionStorage.setItem("hex-seeded", "1");
    localStorage.setItem("atlas.appearance.hex-board", "on");
  });
  await installDesktopRailRuntime(page, files, undefined, { replaceFixture: true, gitPathChanges });
  await page.goto("/ko/?guides=off&e2e=1", { waitUntil: "domcontentloaded" });
  await page.getByTestId("first-run-open").click();
  await expect(page.getByTestId("topology-view-3d")).toBeVisible({ timeout: 90_000 });
  const map = page.getByTestId("hex-board-map");
  await expect(map).toHaveAttribute("data-hex-ready", "true", { timeout: 60_000 });
  return map;
}

async function settled(page: Page) {
  // The camera and the dim cross-fade have both stopped: two identical frames in a row.
  let last = "";
  await expect
    .poll(
      async () => {
        const f = await page.locator('[data-testid="hex-board-map"] canvas').getAttribute("data-frame");
        const parsed = JSON.parse(f ?? "{}") as { offset?: number[]; R?: number; dimT?: number };
        const now = JSON.stringify([parsed.offset, parsed.R, parsed.dimT]);
        const still = now === last;
        last = now;
        return still;
      },
      { intervals: [250, 250, 250, 250, 250, 250] },
    )
    .toBe(true);
  await expect(page.getByTestId("hex-board-map")).toHaveAttribute("data-hex-ready", "true");
}

test("hex board writes the address only on a real change: stale-only and 20 foreign address writes stay bounded", async ({ page }) => {
  test.setTimeout(240_000);
  const vault = dogfoodEvidenceVault();
  await page.clock.install();
  await page.setViewportSize({ width: 1512, height: 982 });
  // Count every history write the page makes, from before the app loads, and separately the
  // writes that name a map view — the app's own. (The framework also re-stamps its router
  // state once after each foreign write; that is one per foreign write, never a loop.)
  await page.addInitScript(() => {
    const w = window as unknown as { __historyWrites: number; __viewWrites: number };
    w.__historyWrites = 0;
    w.__viewWrites = 0;
    for (const name of ["replaceState", "pushState"] as const) {
      const original = history[name].bind(history);
      history[name] = (...args: Parameters<History["replaceState"]>) => {
        w.__historyWrites += 1;
        if (String(args[2] ?? "").includes("view=")) w.__viewWrites += 1;
        return original(...args);
      };
    }
  });
  await openHexBoard(page, vault.files, vault.changes);
  await expect(page.getByTestId("hex-board-map")).toHaveAttribute("data-hex-evidence", "measured", { timeout: 30_000 });
  const writes = () => page.evaluate(() => (window as unknown as { __historyWrites: number }).__historyWrites);
  const viewWrites = () => page.evaluate(() => (window as unknown as { __viewWrites: number }).__viewWrites);

  // Stale only is board state, not address state: pressing it twice writes nothing.
  let before = await writes();
  await page.getByTestId("hex-board-stale-only").click();
  await expect(page.getByTestId("hex-board-stale-only")).toHaveAttribute("aria-pressed", "true");
  // No address write follows the press, and a deferred one would land within this second and a half.
  await page.clock.runFor(1_500);
  await page.getByTestId("hex-board-stale-only").click();
  await page.clock.runFor(1_500);
  expect((await writes()) - before, "stale only wrote the address").toBeLessThanOrEqual(1);

  // Another writer re-writes the address without `view` 20 times, announcing each one with a popstate the way
  // the installed app's route verifier does. The board must not answer each with a write.
  await page.getByTestId("hex-board-stale-only").click();
  before = await writes();
  const viewBefore = await viewWrites();
  await page.evaluate(async () => {
    const bare = location.pathname;
    for (let i = 0; i < 20; i += 1) {
      history.replaceState({}, "", bare);
      window.dispatchEvent(new PopStateEvent("popstate"));
      await new Promise((r) => setTimeout(r, 50));
    }
  });
  // The board never answers a foreign write, a deferred answer included.
  await page.clock.runFor(1_500);
  const total = (await writes()) - before;
  const answered = (await viewWrites()) - viewBefore;
  console.log(`[hex history] foreign=20 total writes=${total} view writes=${answered}`);
  // The view is never written back in answer to someone else's address write (it was 20 before
  // the fix: one per popstate, the ping-pong that tripped WebKit's limit in the app).
  expect(answered).toBe(0);
  // 20 foreign writes plus at most one framework re-stamp each — a bound, not a storm.
  expect(total).toBeLessThanOrEqual(42);
  // The board is still there and still in stale-only.
  await expect(page.getByTestId("hex-board-map")).toHaveAttribute("data-hex-stale-only", "true");
});

// Naming, honesty and walk do not change between `xl` widths, so one width suffices.
for (const viewport of [{ width: 1512, height: 982 }]) {
  test(`hex board on the dogfood vault at ${viewport.width}: named, clear, honest, walkable`, async ({ page }) => {
    test.setTimeout(240_000);
    const vault = dogfoodEvidenceVault({ most: NAMED_CAPABILITIES });
    expect(vault.expectedStale, "enough changed tiles to choose five from").toBeGreaterThan(5);
    await page.setViewportSize(viewport);
    const map = await openHexBoard(page, vault.files, vault.changes);
    await expect(map).toHaveAttribute("data-hex-evidence", "measured", { timeout: 30_000 });
    await expect.poll(() => new URL(page.url()).searchParams.get("view")).toBe("hex");

    // The canvas actually painted (counted inside the page).
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="hex-board-map"] canvas');
            const ctx = canvas?.getContext("2d");
            if (!canvas || !ctx || canvas.width === 0) return 0;
            const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
            const [r0, g0, b0] = [data[0]!, data[1]!, data[2]!];
            let inked = 0;
            for (let i = 0; i < data.length; i += 16) {
              if (Math.abs(data[i]! - r0) + Math.abs(data[i + 1]! - g0) + Math.abs(data[i + 2]! - b0) > 60) inked += 1;
            }
            return inked;
          }),
        { timeout: 30_000 },
      )
      .toBeGreaterThan(5_000);
    await settled(page);

    let board = await readBoard(page);
    console.log(`[hex ${viewport.width}] room=${board.room} drivers=${board.drivers} R=${board.R} namesFrom=${board.namesFrom} band=${board.band} frame=${JSON.stringify(board.frame)}`);
    const caps = board.tiles.filter((t) => t.kind === "capability");
    expect(caps).toHaveLength(vault.capabilities);
    expect(board.tiles.filter((t) => t.kind === "domain")).toHaveLength(vault.domains);
    // A vault this size opens with its names on.
    expect(board.band).toBe("names");
    expect(board.frame.spills).toBe(0);
    // At rest the board draws no stroke between domains: its answer is the tiles' state.
    expect(board.frame.routes).toBe(0);

    // Every tile is named, on screen, inside its own face; no two names overlap.
    const W = viewport.width;
    const H = viewport.height;
    for (const t of board.tiles) {
      expect(t.name.trim().length, `${t.id} has no name`).toBeGreaterThan(0);
      expect(t.label, `${t.id} drew no name`).not.toBeNull();
      const l = t.label!;
      expect(l.x >= t.mark.x - t.mark.r && l.x + l.w <= t.mark.x + t.mark.r, `${t.id} name leaves its face`).toBe(true);
      expect(l.y >= t.mark.y - t.mark.r && l.y + l.h <= t.mark.y + t.mark.r, `${t.id} name leaves its face`).toBe(true);
      expect(t.mark.x > 0 && t.mark.x < W && t.mark.y > 0 && t.mark.y < H, `${t.id} is off screen`).toBe(true);
    }
    const hits: string[] = [];
    for (let i = 0; i < board.tiles.length; i++)
      for (let j = i + 1; j < board.tiles.length; j++) if (overlap(board.tiles[i]!.label!, board.tiles[j]!.label!)) hits.push(`${board.tiles[i]!.id} × ${board.tiles[j]!.id}`);
    expect(hits).toEqual([]);

    // The changed count shown is the count the rule gives, per tile and in the legend, which says it once;
    // the three counts sum to the capability tiles.
    expect(Number(board.stale)).toBe(vault.expectedStale);
    expect(caps.filter((c) => c.evidence === "stale")).toHaveLength(vault.expectedStale);
    expect(caps.filter((c) => c.trust === "changed")).toHaveLength(vault.expectedStale);
    const matching = caps.filter((c) => c.trust === "matches").length;
    expect(matching + vault.expectedStale + caps.filter((c) => c.trust === "unchecked").length).toBe(vault.capabilities);
    expect(board.trust).toEqual([matching, vault.expectedStale, vault.capabilities - matching - vault.expectedStale]);
    await expectTally(page, ...board.trust);
    await expect(page.getByTestId("hex-board-evidence-note")).toHaveCount(0);
    await expect(page.getByTestId("hex-board-stale-only")).toHaveText(topology.hexBoard.staleOnly);

    // Check first: the changed tiles with the most direct dependents, ties by name, at most five.
    const numbered = caps.filter((c) => c.checkFirst != null).sort((a, b) => a.checkFirst! - b.checkFirst!);
    const ranked = caps
      .filter((c) => c.trust === "changed")
      .sort((a, b) => b.dependents - a.dependents || a.name.trim().localeCompare(b.name.trim(), "en"))
      .slice(0, 5);
    expect(numbered.map((c) => c.id)).toEqual(ranked.map((c) => c.id));
    expect(board.frame.checkFirst).toBe(numbered.length);
    if (numbered.length > 0) await expect(page.getByTestId("hex-board-check-first")).toContainText(numbered[0]!.name.trim());

    if (CAPTURE_DIR) mkdirSync(CAPTURE_DIR, { recursive: true });
    const shot = async (name: string) => {
      if (CAPTURE_DIR) await page.screenshot({ path: path.join(CAPTURE_DIR, `${name}-${viewport.width}.png`) });
    };
    await shot("a-overview");

    // Hover: a one-line tooltip beside the tile, clear of every drawn name.
    const inView = caps.filter((c) => c.mark.x > board.canvas!.x + 120 && c.mark.x < W - 200 && c.mark.y > 140 && c.mark.y < H - 160);
    const hoverTarget = inView[0]!;
    await page.mouse.move(board.canvas!.x + hoverTarget.mark.x, board.canvas!.y + hoverTarget.mark.y);
    const tip = page.getByTestId("hex-board-tooltip");
    await expect(tip).toBeVisible();
    await expect(tip).toContainText(hoverTarget.name.trim());
    const tipBox = (await tip.boundingBox())!;
    const tipHits = board.tiles.filter((t) => t.label && overlap({ x: tipBox.x - board.canvas!.x, y: tipBox.y - board.canvas!.y, w: tipBox.width, h: tipBox.height }, t.label));
    expect(tipHits.map((t) => t.id)).toEqual([]);
    await shot("e-hover");
    await page.mouse.move(2, H - 2);
    await expect(tip).toBeHidden();

    // Stale only: stale tiles stay, the rest recede.
    await page.getByTestId("hex-board-stale-only").click();
    await expect(page.getByTestId("hex-board-stale-only")).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => (await readBoard(page)).frame.dimT).toBe(1);
    await settled(page);
    board = await readBoard(page);
    expect(board.frame.staleOnly).toBe(true);
    await shot("d-stale-only");
    await page.getByTestId("hex-board-stale-only").click();
    await expect.poll(async () => (await readBoard(page)).frame.dimT).toBe(0);
    await settled(page);
    board = await readBoard(page);

    // Click a capability: the flat map's inspector opens, its needs are routed.
    const withNeeds = [...caps]
      .filter((c) => c.mark.x > 160 && c.mark.x < W - 420 && c.mark.y > 140 && c.mark.y < H - 160)
      .sort((a, b) => a.mark.x - b.mark.x);
    let clicked: (typeof caps)[number] | null = null;
    for (const c of withNeeds) {
      await page.mouse.click(board.canvas!.x + c.mark.x, board.canvas!.y + c.mark.y);
      await expect(page.getByTestId("topology-node-popover-positioner")).toBeVisible({ timeout: 15_000 });
      await expect.poll(() => page.locator(`[data-hex-id="${c.id}"]`).getAttribute("aria-pressed")).toBe("true");
      await expect.poll(async () => (await readBoard(page)).frame.dimT).toBe(1);
      const f = (await readBoard(page)).frame as { routes?: number };
      if ((f.routes ?? 0) > 0) {
        clicked = c;
        break;
      }
    }
    expect(clicked, "no capability with a relation was clickable").not.toBeNull();
    await expect(page.getByTestId("topology-node-popover-positioner")).toContainText(clicked!.name.trim());
    await settled(page);
    board = await readBoard(page);
    expect(board.frame.focus).toBe(clicked!.id);
    await shot("c-capability");

    // Arrow keys move the selection to the neighbouring tile.
    await page.locator('[data-testid="hex-board-map"] canvas').focus();
    const cellOf = (id: string) => board.tiles.find((t) => t.id === id)!.cell.split(",").map(Number) as [number, number];
    const byCell = new Map(board.tiles.map((t) => [t.cell, t.id] as const));
    const [q, r] = cellOf(clicked!.id);
    const up = byCell.get(`${q},${r - 1}`);
    const down = byCell.get(`${q},${r + 1}`);
    const key = up ? "ArrowUp" : down ? "ArrowDown" : "ArrowRight";
    await page.keyboard.press(key);
    await expect.poll(async () => (await readBoard(page)).tiles.find((t) => t.pressed)?.id).not.toBe(clicked!.id);
    const moved = (await readBoard(page)).tiles.find((t) => t.pressed)!;
    if (up || down) expect(moved.id).toBe(up ?? down);
    await expect(page.getByTestId("topology-node-popover-positioner")).toContainText(moved.name.trim());

    // A domain title: region focus.
    await page.keyboard.press("Escape");
    await expect.poll(async () => (await readBoard(page)).frame.dimT).toBe(0);
    await settled(page);
    board = await readBoard(page);
    const domain = board.tiles.filter((t) => t.kind === "domain").sort((a, b) => a.mark.x - b.mark.x)[0]!;
    await page.mouse.click(board.canvas!.x + domain.mark.x, board.canvas!.y + domain.mark.y);
    await expect.poll(async () => (await readBoard(page)).frame.focus).toBe(domain.id);
    await settled(page);
    await shot("b-domain-focus");

    await page.keyboard.press("Escape");
    await expect.poll(async () => (await readBoard(page)).frame.dimT).toBe(0);
    await settled(page);
    board = await readBoard(page);
    // Chosen by place, not by name, so the vault's own edits cannot remove the tile the hover needs.
    const capability = board.tiles.filter((t) => t.kind === "capability").sort((a, b) => a.mark.x - b.mark.x)[0]!;
    await page.mouse.move(board.canvas!.x + capability.mark.x, board.canvas!.y + capability.mark.y);
    await expect(tip).toContainText(capability.name.trim());
    await shot("g-hover-capability");
    await page.mouse.move(2, H - 2);
    await expect(tip).toBeHidden();

    await page.getByTestId("hex-board-regions-only").click();
    await expect.poll(async () => (await readBoard(page)).band).toBe("regions");
    await settled(page);
    board = await readBoard(page);
    expect(board.frame.routes).toBe(0);
    await shot("h-regions-only");

    await page.getByTestId("hex-board-stale-only").click();
    await expect.poll(async () => (await readBoard(page)).frame.dimT).toBe(1);
    await settled(page);
    await shot("i-regions-only-stale-only");
  });
}

test("hex board on the dogfood vault at 1040 opens on tiles with no resting routes and its check-first numbers", async ({ page }) => {
  test.setTimeout(240_000);
  const vault = dogfoodEvidenceVault({ most: NAMED_CAPABILITIES });
  await page.setViewportSize({ width: 1040, height: 760 });
  await openHexBoard(page, vault.files, vault.changes);
  await settled(page);
  const board = await readBoard(page);
  console.log(`[hex 1040] R=${board.R} band=${board.band} frame=${JSON.stringify(board.frame)}`);
  expect(board.band).toBe("tiles");
  expect(board.frame.routes).toBe(0);
  expect(board.frame.checkFirst).toBe(Math.min(5, vault.expectedStale));
});

test("hex board on a folder whose Git history cannot be read marks every tile not compared and numbers none", async ({ page }) => {
  test.setTimeout(240_000);
  const vault = dogfoodEvidenceVault();
  await page.setViewportSize({ width: 1512, height: 982 });
  const map = await openHexBoard(page, vault.files);
  await expect(page.getByTestId("hex-board-legend")).toHaveAttribute("data-evidence-availability", "unreadable", { timeout: 30_000 });
  await expect(map).toHaveAttribute("data-hex-evidence", "unknown");
  await settled(page);
  const board = await readBoard(page);
  const caps = board.tiles.filter((t) => t.kind === "capability");
  expect(caps.map((c) => c.trust).filter((trust) => trust !== "unchecked")).toEqual([]);
  expect(caps.filter((c) => c.checkFirst != null)).toEqual([]);
  expect(board.frame.checkFirst).toBe(0);
  await expectTally(page, 0, 0, vault.capabilities);
  await expect(page.getByTestId("hex-board-check-first")).toHaveCount(0);
  await expect(page.getByTestId("hex-board-evidence-note")).toHaveText(topology.hexBoard.evidenceUnreadable);
  if (CAPTURE_DIR) {
    mkdirSync(CAPTURE_DIR, { recursive: true });
    await page.screenshot({ path: path.join(CAPTURE_DIR, "j-unreadable-1512.png") });
  }
});

type HexPaint = { t: number; arrived: boolean };

async function recordHexPaints(page: Page, key: string) {
  await page.evaluate((slot) => {
    const w = window as unknown as Record<string, HexPaint[]>;
    const paints: HexPaint[] = (w[slot] = []);
    let last = "";
    const tick = (t: number) => {
      const f = document.querySelector<HTMLCanvasElement>('[data-testid="hex-board-map"] canvas')?.dataset.frame;
      if (f && f !== last) {
        last = f;
        paints.push({ t, arrived: (JSON.parse(f) as { arrived: boolean }).arrived });
      }
      if (paints.length < 400) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, key);
}

async function readHexPaints(page: Page, key: string): Promise<HexPaint[]> {
  return page.evaluate((slot) => (window as unknown as Record<string, HexPaint[]>)[slot]!, key);
}

async function switchViewWithoutPick(page: Page, hex: boolean) {
  await page.evaluate((on) => {
    const value = on ? "on" : "off";
    window.localStorage.setItem("atlas.appearance.hex-board", value);
    window.dispatchEvent(new StorageEvent("storage", { key: "atlas.appearance.hex-board", newValue: value }));
  }, hex);
}

test("hex board assembles once per folder, ring by ring, settled within 600 ms", async ({ page }) => {
  test.setTimeout(240_000);
  const vault = dogfoodEvidenceVault();
  await page.setViewportSize({ width: 1512, height: 982 });
  await installDesktopRailRuntime(page, vault.files, undefined, { replaceFixture: true, gitPathChanges: vault.changes });
  await page.goto("/ko/?guides=off&e2e=1", { waitUntil: "domcontentloaded" });
  await page.getByTestId("first-run-open").click();
  await expect(page.getByTestId("topology-view-3d")).toBeVisible({ timeout: 90_000 });
  await recordHexPaints(page, "__hexFirstVisit");
  await switchViewWithoutPick(page, true);
  await expect(page.getByTestId("hex-board-map")).toHaveAttribute("data-hex-ready", "true", { timeout: 60_000 });
  const frames = await readHexPaints(page, "__hexFirstVisit");
  const moving = frames.filter((f) => !f.arrived);
  const settledAt = frames.find((f, i) => f.arrived && i > 0 && !frames[i - 1]!.arrived);
  console.log(`[hex arrival] frames=${frames.length} moving=${moving.length} span=${moving.length ? Math.round(moving[moving.length - 1]!.t - moving[0]!.t) : 0}ms`);
  expect(moving.length, "the board never assembled").toBeGreaterThan(3);
  expect(settledAt!.t - moving[0]!.t).toBeLessThanOrEqual(600 + 60);
  await switchViewWithoutPick(page, false);
  await expect(page.getByTestId("hex-board-map")).toHaveCount(0);
  await recordHexPaints(page, "__hexSecondVisit");
  await switchViewWithoutPick(page, true);
  await expect(page.getByTestId("hex-board-map")).toHaveAttribute("data-hex-ready", "true", { timeout: 60_000 });
  const again = await readHexPaints(page, "__hexSecondVisit");
  expect(again.length, "the second visit painted nothing").toBeGreaterThan(0);
  expect(again.filter((f) => !f.arrived), "the second visit to the view assembled again").toEqual([]);
});

test("hex board at 300 capabilities opens on region nameplates, none over a tile or another plate", async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1512, height: 982 });
  const map = await openHexBoard(page, syntheticVault(300, 18));
  await expect(map).toHaveAttribute("data-hex-capabilities", "300");
  await settled(page);
  const board = await readBoard(page);
  console.log(`[hex 300] R=${board.R} band=${board.band} frame=${JSON.stringify(board.frame)}`);
  expect(board.band).toBe("regions");
  expect(board.frame.routes).toBe(0);
  const plates = board.tiles.filter((t) => t.plate).map((t) => ({ id: t.id, box: t.plate! }));
  expect(plates).toHaveLength(19);
  const hits: string[] = [];
  for (let i = 0; i < plates.length; i++) {
    for (let j = i + 1; j < plates.length; j++) if (overlap(plates[i]!.box, plates[j]!.box)) hits.push(`${plates[i]!.id} × ${plates[j]!.id}`);
    for (const t of board.tiles) {
      const r = t.mark.r;
      if (overlap(plates[i]!.box, { x: t.mark.x - r, y: t.mark.y - r * 0.866, w: 2 * r, h: 2 * r * 0.866 })) hits.push(`${plates[i]!.id} × tile ${t.id}`);
    }
  }
  expect(hits).toEqual([]);
  if (CAPTURE_DIR) {
    mkdirSync(CAPTURE_DIR, { recursive: true });
    await page.screenshot({ path: path.join(CAPTURE_DIR, "f-scale-300-1512.png") });
  }
});
