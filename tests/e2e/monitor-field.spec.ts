import { expect, test, type Page } from "@playwright/test";

import { LARGE, SMALL, layOut, lightsOf, pathsOf, workOf, type LaidOut, type Lit } from "./monitor-field-fixture";
import { FIVE, monitorWorld, withSample, type SampleSession } from "./monitor-sessions-fixture";
import { bridgeCalls, failOnConsoleNoise, openWorkStatus, setField, setHidden, setLights } from "./work-status-bridge";

/**
 * The field of files on Monitor's Sessions tab, with the bridge stubbed: the page's half of
 * criterion 5 of `docs/specs/2026-12-22-work-monitor.md`. What is lit, named and glowing is proven
 * in `src/views/work-status/ui/sessions/field`, and how often Rust is asked in `use-field.test.tsx`.
 */

const WALK = "fix-first-use-walk";
const SPEC = "docs-session-list-spec";
const WHO = FIVE.slice(0, 4).map(({ pid, branch }) => ({ pid, worktreeId: branch.replaceAll("/", "-") }));
/** Files the first session's row lists, one of them past the first ten. */
const [NEAR, FAR] = ["src/widgets/walk/view/walk-part-2.ts", "src/widgets/walk/view/walk-part-25.ts"];
const LISTED = [NEAR, FAR, ...pathsOf(SMALL)];

const field = (page: Page) => page.getByTestId("field");
const lights = (page: Page) => page.getByTestId("field-lights");
const card = (page: Page) => page.getByTestId("field-card");
const rowOf = (page: Page, name: string) => page.getByTestId("monitor-row").filter({ hasText: name });

/** Opens Monitor at 1440 x 900 on `samples`, over a field that is laid out for its pane. */
async function openField(page: Page, paths: readonly string[], lit: (nowMs: number) => Lit[], { samples = FIVE, width = 1440, height = 900 }: { samples?: readonly SampleSession[]; width?: number; height?: number } = {}): Promise<LaidOut> {
  const nowMs = Date.now();
  const world = monitorWorld(nowMs, samples);
  await openWorkStatus(page, world.rows, world.activity, { sessions: world.sessions, width, height });
  const laid = await layAnew(page, paths, 50);
  await setLights(page, lightsOf(laid, lit(nowMs), nowMs));
  await readAgain(page);
  await expect(field(page)).toHaveAttribute("data-generation", "50");
  return laid;
}

async function layAnew(page: Page, paths: readonly string[], generation: number): Promise<LaidOut> {
  // Its own px, before the page's zoom.
  const area = await page.getByTestId("field-area").evaluate((box: HTMLElement) => ({ width: box.offsetWidth, height: box.offsetHeight }));
  const laid = layOut(paths, area.width, area.height, generation);
  await setField(page, laid.read, Object.fromEntries(laid.namesOf));
  return laid;
}

/** A page shown again reads at once, not at the next five-second beat. */
async function readAgain(page: Page) {
  await setHidden(page, true);
  await setHidden(page, false);
}

async function placeOf(page: Page, laid: LaidOut, path: string) {
  const area = (await page.getByTestId("field-area").boundingBox())!;
  const steps = Buffer.from(laid.read.positions, "base64");
  const dot = laid.dotOf.get(path)!;
  return { x: area.x + steps.readUInt16LE(dot * 4) / 16, y: area.y + steps.readUInt16LE(dot * 4 + 2) / 16 };
}

async function pointAt(page: Page, laid: LaidOut, path: string) {
  const { x, y } = await placeOf(page, laid, path);
  await page.mouse.move(x, y);
}

const ringAt = async (page: Page) => {
  const box = await page.getByTestId("field-ring").boundingBox();
  return box && { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
const near = async (page: Page, laid: LaidOut, path: string) => {
  const [ring, dot] = [await ringAt(page), await placeOf(page, laid, path)];
  return ring !== null && Math.hypot(ring.x - dot.x, ring.y - dot.y) < 1.5;
};
const askedNames = async (page: Page) => (await bridgeCalls(page)).invoked.filter(({ command }) => command === "work_status_field_names").map(({ args }) => JSON.parse(args) as { generation: number; dot: number });

test.describe("Monitor's field of files", () => {
  failOnConsoleNoise();

  test("asks for the name of the grey dot under the pointer, and for no other", async ({ page }) => {
    const paths = pathsOf(LARGE);
    const lit = workOf(paths, WHO);
    const laid = await openField(page, paths, () => lit);
    await expect(lights(page)).toHaveAttribute("data-lit", String(new Set(lit.map(({ path }) => path)).size));
    expect(await askedNames(page)).toEqual([]);

    const isLit = new Set(lit.map(({ path }) => path));
    const grey = paths.filter((path) => path.startsWith("docs/records/") && !isLit.has(path))[40]!;
    await pointAt(page, laid, grey);
    await expect(page.getByTestId("field-dot-name")).toHaveText(grey);
    await pointAt(page, laid, lit.find(({ uncommitted }) => uncommitted!.length > 1)!.path);
    await expect(card(page)).toBeVisible();
    await expect(page.getByTestId("field-dot-name")).toHaveCount(0);
    expect(await askedNames(page)).toEqual([{ repositoryPath: expect.any(String), generation: 50, dot: laid.dotOf.get(grey) }]);
  });

  test("rings each file changed in two worktrees, and lists them with both branches", async ({ page }) => {
    const paths = pathsOf(LARGE);
    await openField(page, paths, () => workOf(paths, WHO));
    await expect(lights(page)).toHaveAttribute("data-twice", "7");
    const see = page.getByRole("button", { name: "See 7 files" });
    await see.click();
    const listed = page.getByTestId("field-twice").getByRole("listitem");
    await expect(listed).toHaveCount(7);
    await expect(listed.first()).toContainText("fix/first-use-walk");
    await expect(listed.first()).toContainText("docs/session-list-spec");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("field-twice")).toBeHidden();
    await expect(see).toBeFocused();
  });

  test("says who read and who changed a lit file, and Escape closes that before anything else", async ({ page }) => {
    const laid = await openField(page, LISTED, () => [{ path: NEAR, opened: [[503, 90]], uncommitted: [[WALK, 200], [SPEC, 400]] }]);
    // A pointer that comes before the lights finds a grey dot, and says nothing until it moves again.
    await expect(lights(page)).toHaveAttribute("data-lit", "1");
    await pointAt(page, laid, NEAR);
    await expect(card(page)).toContainText("walk-part-2.ts");
    await expect(card(page).getByRole("listitem")).toHaveText([/^3.*Read/, /^1.*Not committed/, /^2.*Not committed/]);
    await page.keyboard.press("Escape");
    await expect(card(page)).toBeHidden();
    await expect(field(page)).toBeVisible();
  });

  test("shows one session's lights while its row is under the pointer, and all again after", async ({ page }) => {
    const paths = pathsOf(SMALL);
    await openField(page, paths, () => [{ path: paths[10]!, opened: [[501, 90]] }, { path: paths[90]!, opened: [[502, 100]] }, { path: paths[150]!, opened: [[502, 120]] }]);
    await expect(lights(page)).toHaveAttribute("data-lit", "3");
    await rowOf(page, "A long session name").hover();
    await expect(field(page)).toHaveAttribute("data-only", "k2");
    await expect(lights(page)).toHaveAttribute("data-lit", "2");
    await page.mouse.move(2, 890);
    await expect(lights(page)).toHaveAttribute("data-lit", "3");
  });

  test("opens the session of a pressed light with its file marked, and rings the dot of a listed file in focus", async ({ page }) => {
    const laid = await openField(page, LISTED, () => [{ path: NEAR, uncommitted: [[WALK, 200]] }, { path: FAR, uncommitted: [[WALK, 300]] }]);
    await expect(lights(page)).toHaveAttribute("data-lit", "2");
    const { x, y } = await placeOf(page, laid, FAR);
    await page.mouse.click(x, y);
    const file = (path: string) => page.locator(`[data-testid=monitor-opened-file][data-file="${path}"] button`);
    await expect(rowOf(page, "First use, step by step").getByTestId("monitor-opened")).toBeVisible();
    await expect(file(FAR)).toHaveAttribute("aria-pressed", "true");
    await expect(file(FAR)).toBeInViewport();
    await page.mouse.move(2, 890);
    await expect.poll(() => near(page, laid, FAR), "the marked file's dot keeps its ring").toBe(true);

    await file(NEAR).focus();
    await expect.poll(() => near(page, laid, NEAR), "the ring follows focus").toBe(true);
    await expect(file(NEAR)).toHaveAttribute("aria-pressed", "false");
  });

  test("draws a command and a file name whole where they fit, on a page zoomed for a large window", async ({ page }) => {
    // 7.8 px a character: 55 fit the 442 px of the list's line, and would not at 1.1 times the width.
    const command = "pnpm vitest --run --reporter=dot --bail=1 --shard=12/40";
    const samples = withSample(FIVE, 501, { steps: [{ words: command.split(" "), startedAgoS: 5, endedAgoS: null }], files: [] });
    const paths = pathsOf(SMALL);
    const at = paths.findIndex((path) => path.startsWith("app/panels/"));
    const opened = (path: string) => () => [{ path, opened: [[501, 5]] as [number, number][] }];
    const laid = await openField(page, paths, opened(paths[at]!), { samples, width: 2400, height: 1500 });
    const line = rowOf(page, "First use, step by step").getByText(command, { exact: true });
    await expect(line).toBeVisible();
    expect(await line.evaluate((element) => element.scrollWidth <= element.clientWidth), "the list cuts nothing off").toBe(true);

    const folder = laid.read.folders.find((plate) => plate.path === "app/panels")!;
    const name = `${"longest-name-that-fits-its-folder-".repeat(9).slice(0, Math.floor((folder.w - 50) / 7.8) - 3)}.ts`;
    const renamed = paths.with(at, `app/panels/${name}`);
    const next = await layAnew(page, renamed, 51);
    await setLights(page, lightsOf(next, opened(renamed[at]!)(), Date.now(), 2));
    await readAgain(page);
    await expect(page.locator("[data-testid=field-tag][data-session=k1]")).toHaveText(`1${name}`);
  });

  test("drops the lights of an older field, whose dots were other files", async ({ page }) => {
    const paths = pathsOf(SMALL);
    await openField(page, paths, () => [{ path: paths[10]!, opened: [[501, 90]] }, { path: paths[90]!, opened: [[502, 100]] }]);
    await expect(lights(page)).toHaveAttribute("data-lit", "2");
    const more = [...paths, "app/panels/added.ts"];
    const next = await layAnew(page, more, 51);
    await setLights(page, lightsOf(next, [{ path: "app/panels/added.ts", opened: [[501, 80]] }], Date.now(), 2));
    await readAgain(page);
    await expect(field(page)).toHaveAttribute("data-generation", "51");
    await expect(lights(page)).toHaveAttribute("data-lit", "1");
    await pointAt(page, next, "app/panels/added.ts");
    await expect(card(page)).toContainText("app/panels/added.ts");
  });

  test("lights nothing for a program with no row, and does not call a field whole that left a worktree out", async ({ page }) => {
    const paths = pathsOf(SMALL);
    const laid = await openField(page, paths, () => [{ path: paths[10]!, opened: [[501, 90]] }, { path: paths[90]!, opened: [[999, 100]] }]);
    await expect(lights(page)).toHaveAttribute("data-lit", "1");
    await expect(page.getByRole("region", { name: /^280 files; / })).toBeVisible();
    await setLights(page, lightsOf(laid, [], Date.now(), 2, { leftOut: [WALK] }));
    await readAgain(page);
    await expect(page.getByRole("region", { name: "Files the sessions work in" })).toBeVisible();
  });

  test("says that Git could not list the names, and draws the field once it can", async ({ page }) => {
    const paths = pathsOf(SMALL);
    const laid = await openField(page, paths, () => []);
    const again = { ...laid.read, generation: 52 };
    await setField(page, { ...laid.read, status: "failed", generation: 0, files: 0, folders: [], leaves: [], positions: "" });
    await readAgain(page);
    await expect(page.getByTestId("field-line")).toContainText("Git could not list the file names");
    await expect(field(page)).toHaveCount(0);
    await setField(page, again);
    await readAgain(page);
    await expect(field(page)).toHaveAttribute("data-generation", "52");
    await expect(page.getByTestId("field-line")).toHaveCount(0);
  });
});

for (const motion of ["no-preference", "reduce"] as const) {
  test(`draws a frame only while a light arrives, and none at rest or hidden (${motion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: motion });
    await page.clock.install();
    await page.addInitScript(() => {
      const target = window as unknown as { __lightPaints: number };
      target.__lightPaints = 0;
      const clear = CanvasRenderingContext2D.prototype.clearRect;
      CanvasRenderingContext2D.prototype.clearRect = function (...box) {
        if (this.canvas.dataset.testid === "field-lights") target.__lightPaints += 1;
        return clear.apply(this, box);
      };
    });
    const paints = () => page.evaluate(() => (window as unknown as { __lightPaints: number }).__lightPaints);
    const run = async (ms: number) => {
      for (let left = ms; left > 0; left -= 250) await page.clock.runFor(250);
    };
    /** How often the lights are painted over `ms` of the page's own clock. */
    const paintsIn = async (ms: number) => {
      const before = await paints();
      await run(ms);
      return (await paints()) - before;
    };
    const paths = pathsOf(SMALL);
    const pageNow = () => page.evaluate(() => Date.now());
    const laid = await openField(page, paths, () => [{ path: paths[10]!, opened: [[501, 20]] }]);
    await run(1_000);
    await expect(lights(page)).toHaveAttribute("data-lit", "1");
    expect(await paintsIn(4_000), "a glow that stands").toBe(0);

    const before = await paints();
    await setLights(page, lightsOf(laid, [{ path: paths[10]!, opened: [[501, 25]] }, { path: paths[90]!, opened: [[502, 0]] }], await pageNow(), 2));
    // The next beat reads it, within five seconds of the page's clock.
    for (let beat = 0; beat < 24 && (await lights(page).getAttribute("data-lit")) !== "2"; beat += 1) await run(250);
    await expect(lights(page)).toHaveAttribute("data-lit", "2");
    await run(2_000);
    const arriving = (await paints()) - before;
    if (motion === "reduce") expect(arriving, "drawn once, without motion").toBe(1);
    else expect(arriving, "the arrival").toBeGreaterThan(20);
    expect(await paintsIn(4_000), "after the arrival").toBe(0);

    await setHidden(page, true);
    const shown = await bridgeCalls(page);
    expect(await paintsIn(4_000), "while hidden").toBe(0);
    const after = await bridgeCalls(page);
    expect(after.hiddenFrames - shown.hiddenFrames, "frames asked for while hidden").toBe(0);
    expect(after.invoked.slice(shown.invoked.length).filter(({ command }) => command.startsWith("work_status_field"))).toEqual([]);
  });
}
