import { waitForDocumentPaint, waitForFiniteAnimations } from '../visual-ready';
import { expect, test, type ElementHandle, type Page } from "@playwright/test";

import { judgeText } from "../../../scripts/lib/design/contrast.mjs";
import { APP_AUDITED_ROUTES, CODE_FOLDER_ROUTES, ORGANIZATION_ROUTES } from "../audited-routes";
import { openOrganizationAuditWindow } from "./organization-audit-window";
import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { visitInApp } from "../navigate-in-app";
import { waitForPageSettled } from "../settle";

/**
 * Hover is measured by hovering and reading `getComputedStyle`; stylesheet inference picks the wrong
 * rule. Not seen: non-text contrast, child ink changed by `group-hover:`, vault-only surfaces.
 */
// Each test owns its page and pointer; no file hooks or shared mutable state.
test.describe.configure({ mode: 'parallel' });
test.use({ bypassCSP: true });

const VIEWPORT = { width: 1512, height: 900 };

/** Composites ancestors' translucent backgrounds into an opaque one (required in an app with many alpha tokens). */
const SOLID_FN = `(el) => {
  const stack = [];
  for (let n = el; n; n = n.parentElement) {
    const m = /rgba?\\(([^)]+)\\)/.exec(getComputedStyle(n).backgroundColor);
    if (!m) continue;
    const q = m[1].split(/[\\s,/]+/).filter(Boolean).map(Number);
    const a = q.length > 3 ? q[3] : 1;
    if (a <= 0) continue;
    stack.push([q[0], q[1], q[2], a]);
    if (a >= 1) break;
  }
  let base = [8, 9, 10];
  for (let i = stack.length - 1; i >= 0; i--) {
    const [r, g, bl, a] = stack[i];
    base = [r * a + base[0] * (1 - a), g * a + base[1] * (1 - a), bl * a + base[2] * (1 - a)];
  }
  return 'rgb(' + base.map(Math.round).join(', ') + ')';
}`;

/**
 * Everything a stylesheet can select a control by: its own opening tag and every ancestor's, without the
 * ids React numbers afresh for each mount. Two controls with one key and one resting state get one hover state.
 */
const STYLE_KEY_FN = `(el) => {
  const generated = /\\s(?:id|for|aria-(?:controls|labelledby|describedby|owns|activedescendant))="[^"]*"/g;
  let key = '';
  for (let n = el; n; n = n.parentElement) key += n.cloneNode(false).outerHTML.replace(generated, '') + '\\n';
  return key;
}`;

type Sample = { key: string; fg: string; bg: string; fontSizePx: number; fontWeight: string; label: string; tag: string };

async function readState(el: ElementHandle<Element>): Promise<Sample | null> {
  return el
    .evaluate((node, { S, K }) => {
      if (!node.isConnected) return null;
      const solid = eval(S) as (n: Element) => string;
      const styleKey = eval(K) as (n: Element) => string;
      const c = getComputedStyle(node);
      return {
        key: styleKey(node),
        fg: c.color,
        bg: solid(node),
        fontSizePx: parseFloat(c.fontSize),
        fontWeight: c.fontWeight,
        label: (node.textContent || node.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ").slice(0, 30),
        tag: node.tagName.toLowerCase(),
      };
    }, { S: SOLID_FN, K: STYLE_KEY_FN })
    .catch(() => null);
}

/**
 * ⚠️ **Read every resting state first, in one pass.**
 *
 * The first version looped per control: read, hover, then move the mouse to (2,2).
 * That (2,2) sat **on the left rail**, and when the planted probe was placed at
 * (0,0) it sat there too — so the next control's "resting state" was read **while
 * already hovered**, making rest == hover, which classified as "hover does not
 * change the colour" and skipped silently. The self-verification probe failed in
 * exactly that hole and caught it.
 *
 * So resting states are collected in one pass **before anything is hovered.**
 */
/**
 * Moves the pointer somewhere with no control **before** collecting resting states.
 *
 * Without this, calling `auditRoute` twice on the same page reads the second sweep's
 * resting states **while the last control the first sweep hovered is still
 * hovered**. That control becomes rest == hover, classifies as "hover does not
 * change the colour", and drops out silently — and the route sweep and its planted
 * probe call it exactly that way.
 *
 * ⚠️ **Never use a fixed coordinate.** The accident recorded in this file's preamble
 * was assuming (2,2) was safe when it was on the left rail. Candidates are probed to
 * find **a point that really has no control**, and if none is found that fact is
 * surfaced.
 */
async function parkPointer(page: Page): Promise<void> {
  const { width, height } = VIEWPORT;
  const candidates: Array<[number, number]> = [
    [Math.floor(width / 2), height - 2],
    [width - 2, Math.floor(height / 2)],
    [Math.floor(width / 2), 2],
    [2, height - 2],
  ];
  for (const [x, y] of candidates) {
    const clear = await page
      .evaluate(
        ([px, py]) => {
          const el = document.elementFromPoint(px, py);
          return !el || !el.closest("a[href],button,[role=button],summary");
        },
        [x, y],
      )
      .catch(() => false);
    if (clear) {
      await page.mouse.move(x, y);
      await waitForFiniteAnimations(page);
      return;
    }
  }
  throw new Error("no empty spot to move the pointer to, so the resting state may be read while hovered");
}

/**
 * `hovered` carries the controls earlier routes measured: the rail and the header stand on every route, so a
 * sweep that hovers them again pays most of its time for one answer. A repeat counts as compared, and an
 * offender is reported on the route it was first seen on.
 */
async function auditRoute(page: Page, hovered: Set<string> = new Set()) {
  const offenders: string[] = [];
  let compared = 0;
  let repeated = 0;
  let colorChanged = 0;
  let mainCompared = 0;
  await parkPointer(page);
  /*
   * Each control is held by identity, never re-found by its index. A hover that scrolls near the
   * home page's harness film mounts an inert screen whose controls come and go as the film plays,
   * so an index taken first named another control by hover time — compared with a neighbour's
   * resting state, or past the shrunken list where each read waited out the action timeout.
   */
  const controls = (await page.locator("a[href],button,[role=button],summary").elementHandles()) as ElementHandle<Element>[];
  const resting: (Sample | null)[] = [];
  for (const el of controls) resting.push(await readState(el));
  for (const [i, el] of controls.entries()) {
    const visible = await el
      .evaluate((node) => {
        // A control the page removed since the resting pass cannot be hovered.
        if (!node.isConnected) return false;
        // An inert subtree, such as a film playing the real screen as a picture, takes no pointer: nobody can hover it.
        if (node.closest("[inert]")) return false;
        const c = getComputedStyle(node), r = node.getBoundingClientRect();
        /*
         * Controls outside the first viewport are measured: Playwright's `hover()` scrolls into view itself,
         * and colours do not change with scroll.
         */
        return (
          r.width > 6 && r.height > 6 && c.visibility !== "hidden" && Number(c.opacity) > 0.05 &&
          !(node as HTMLButtonElement).disabled && node.getAttribute("aria-disabled") !== "true"
        );
      })
      .catch(() => false);
    if (!visible) continue;

    const rest = resting[i];
    if (!rest) continue;
    const identity = `${rest.fg} ${rest.bg} ${rest.fontSizePx} ${rest.fontWeight} ${rest.key}`;
    if (hovered.has(identity)) {
      compared++;
      repeated++;
      if (rest.key.includes("<main")) mainCompared++;
      continue;
    }
    const reached = await el.hover({ timeout: 1500 }).then(() => true).catch(() => false);
    if (!reached) continue;
    await waitForFiniteAnimations(page);
    const hover = await readState(el);
    if (!hover) continue;
    // An unchanged pair is still a measured hover state. Counting only colour
    // changes made the compact Projects index look unmeasured, although all four
    // body links keep their text/background colours steady by design.
    compared++;
    hovered.add(identity);
    if (await el.evaluate(node => !!node.closest("main"))) mainCompared++;
    if (hover.fg !== rest.fg || hover.bg !== rest.bg) colorChanged++;
    const R = judgeText(rest);
    const H = judgeText({ ...hover, fontSizePx: rest.fontSizePx, fontWeight: rest.fontWeight });
    // A parse failure is not a pass but a non-measurement — never skipped silently.
    expect(R?.ratio, `could not measure the resting state: ${rest.tag}«${rest.label}»`).toBeDefined();
    expect(H?.ratio, `could not measure the hover state: ${rest.tag}«${rest.label}»`).toBeDefined();
    if (R!.passes && !H!.passes)
      offenders.push(`${rest.tag}«${rest.label}» ${R!.ratio} → ${H!.ratio} (required ${H!.required})`);
  }
  await Promise.all(controls.map((el) => el.dispose()));
  return { offenders, compared, repeated, colorChanged, mainCompared };
}

const HOVER_ROUTES = APP_AUDITED_ROUTES;

/**
 * One opened folder for every route: the folder is what costs, and a route visit keeps it.
 * `auditRoute` parks the pointer before each resting pass, so the last control hovered on one
 * route is never read as resting on the next.
 */
test("every app route keeps AA contrast on hover, and the instrument catches a planted shortfall", async ({ page, browser, baseURL }) => {
  // A hang detector: about ten seconds of hovering per route.
  test.setTimeout(HOVER_ROUTES.length * 30_000);
  await installDesktopRailRuntime(page);
  await page.setViewportSize(VIEWPORT);
  await mountDesktopVault(page, "ko");
  let homeColorChanged = 0;
  const organization = await openOrganizationAuditWindow(browser, baseURL, VIEWPORT);
  const hovered = new Set<string>();
  const visits = [
    ...CODE_FOLDER_ROUTES.map((route) => ({ app: page, route })),
    ...ORGANIZATION_ROUTES.map((route) => ({ app: organization, route })),
  ];
  for (const { app, route } of visits) {
    await test.step(route, async () => {
      await visitInApp(app, `${route}${route.includes("?") ? "&" : "?"}guides=off`);
      if (route === "/ko/docs/") {
        await expect(
          app.locator('[data-testid="map-documents-panel"] [data-docs-viewer]'),
        ).toBeVisible();
      }
      await app.waitForSelector("main", { timeout: 20_000 });
      // `/` exports a stand-in and chooses first run or the map in the browser, after `load`.
      if (route === "/ko/") await expect(app.getByTestId("app-nav-rail")).toBeVisible();
      // A screen that needs the folder waits on the opening pane, marked busy, until the folder is read.
      await waitForPageSettled(app);
      await waitForDocumentPaint(app);
      const { offenders, compared, repeated, colorChanged, mainCompared } = await auditRoute(app, hovered);
      console.info(JSON.stringify({ route, compared, repeated, colorChanged, mainCompared }));
      if (route === "/ko/") homeColorChanged = colorChanged;
      // Require actual successful hover/read pairs, not a minimum number of
      // style changes. The planted probe at the end proves the detector moves.
      expect.soft(compared, `${route}: too few controls were measured on hover`).toBeGreaterThanOrEqual(3);
      if (route === "/ko/projects/" || route === "/ko/project/fallback/") {
        // Both URLs open the compact index. Shell-only evidence is insufficient:
        // measure New project plus the row's name, detail and map links.
        expect.soft(mainCompared, `${route}: Project actions were not measured`).toBeGreaterThanOrEqual(4);
        await expect.soft(app.getByTestId("project-selector-card").first()).toBeVisible();
        await expect.soft(app.getByTestId("project-selector-new-cta")).toBeVisible();
      }
      expect.soft(offenders, `${route}: passes at rest but breaks AA on hover`).toEqual([]);
    });
  }
  await organization.context().close();

  /*
   * The detector is not running over an empty set (`/gate-probe`): the home screen has colours
   * that change on hover, and a planted failing pair (#5e6ad2 -> #828fff with white ink) is caught.
   * The earlier stylesheet-inference instrument failed silently exactly here.
   */
  await test.step("planted shortfall", async () => {
    expect(homeColorChanged, "no control changes color on hover, so the gate spins idle").toBeGreaterThan(5);
    await page.goto("/ko/?guides=off", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("app-nav-rail")).toBeVisible();
    await waitForDocumentPaint(page);
    await page.addStyleTag({
      content: ".__hover_probe{background:rgb(94,106,210);color:#fff;font-size:14px;font-weight:600}.__hover_probe:hover{background:rgb(130,143,255)}",
    });
    await page.evaluate(() => {
      const b = document.createElement("button");
      b.className = "__hover_probe";
      b.textContent = "probe";
      b.style.cssText += ";width:80px;height:24px;position:fixed;top:0;left:0;z-index:99999";
      document.body.prepend(b);
    });
    const after = await auditRoute(page);
    expect(
      after.offenders.some((o) => o.includes("probe")),
      "the planted hover shortfall is not caught, so this gate's zero findings are not evidence",
    ).toBe(true);
  });
});

test("steady-colour hover states are measured without inventing a colour change", async ({ page }) => {
  await page.setViewportSize(VIEWPORT);
  await page.setContent(`<main style="background:rgb(8,9,10)">
    <style>button { width:80px; height:32px; margin:8px; color:rgb(255,255,255); background:rgb(30,30,30); font:14px sans-serif; }</style>
    <button>First</button><button>Second</button><button>Third</button>
  </main>`);
  const report = await auditRoute(page);
  expect(report.compared).toBe(3);
  expect(report.mainCompared).toBe(3);
  expect(report.colorChanged).toBe(0);
  expect(report.offenders).toEqual([]);
  await page.locator("button").evaluateAll(nodes => nodes.forEach(node => node.remove()));
  const empty = await auditRoute(page);
  expect(empty.compared).toBe(0);
  expect(empty.mainCompared).toBe(0);
});

for (const [change, frames] of [["mounts more", 6], ["drops some", 1]] as const) {
  test(`a control keeps its own resting state when an inert film ahead of it ${change} controls mid-sweep`, async ({ page }) => {
    await page.setViewportSize(VIEWPORT);
    await page.setContent(`<main style="background:rgb(8,9,10)">
      <style>button { width:80px; height:32px; margin:8px; color:rgb(255,255,255); background:rgb(30,30,30); font:14px sans-serif; }
      .short:hover { background:rgb(200,200,200); }</style>
      <button class="cue">Cue</button>
      <div class="film" inert>${"<button>Frame</button>".repeat(4)}</div>
      <button>Steady</button><button class="short">Short</button>
    </main>`);
    // Like the home page's harness film: a hover nearby swaps the film's inert controls while the sweep runs.
    await page.evaluate((count) => {
      const film = document.querySelector(".film")!;
      document.querySelector(".cue")!.addEventListener("pointerenter", () => {
        film.innerHTML = "<button>Frame</button>".repeat(count);
      }, { once: true });
    }, frames);
    const report = await auditRoute(page);
    expect(report.compared, "Cue, Steady and Short are each hovered once").toBe(3);
    expect(report.offenders).toEqual([expect.stringContaining("«Short»")]);
  });
}
