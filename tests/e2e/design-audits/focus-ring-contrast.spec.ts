import { expect, test } from "@playwright/test";
import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { visitInApp } from "../navigate-in-app";
import { waitForPageSettled } from "../settle";

/**
 * Each ring is composited with its real ground, since the uncomposited colour hides the defect.
 * The denominator is reported so a 0 is not read as nothing looked at.
 */

const ROUTES = ["/ko/", "/ko/topology/", "/ko/docs/", "/ko/projects/", "/ko/agents/"];
const FLOOR = 3;

/*
 * ⚠️ **Measure with transitions off.** A trap already recorded in this repository:
 * reading computed values immediately after focusing returns **the value from before
 * the transition starts**. These controls carry `transition-[…,box-shadow,…]`, so
 * measuring without disabling transitions reads every healthy ring as transparent
 * (measured: 6 false violations).
 */
const KILL_MOTION = `(() => {
  if (document.getElementById("focus-audit-no-motion")) return true;
  const style = document.createElement("style");
  style.id = "focus-audit-no-motion";
  style.textContent = "*, *::before, *::after { transition: none !important; animation: none !important; }";
  document.head.appendChild(style);
  return true;
})()`;

const AUDIT = `(() => {
  const lin = (c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const L = (p) => 0.2126 * lin(p[0]) + 0.7152 * lin(p[1]) + 0.0722 * lin(p[2]);
  const ratio = (a, b) => { const x = L(a), y = L(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const parse = (s) => {
    const m = String(s).match(/rgba?\\((\\d+(?:\\.\\d+)?),\\s*(\\d+(?:\\.\\d+)?),\\s*(\\d+(?:\\.\\d+)?)(?:,\\s*([\\d.]+))?\\)/);
    return m ? [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]] : null;
  };
  const behind = (el) => {
    let cur = el;
    while (cur) {
      const c = parse(getComputedStyle(cur).backgroundColor);
      if (c && c[3] > 0.9) return [c[0], c[1], c[2]];
      cur = cur.parentElement;
    }
    return [8, 9, 10];
  };
  const nodes = Array.from(document.querySelectorAll(
    'button:not(:disabled), a[href], summary, [role="button"], [tabindex]:not([tabindex="-1"])'
  )).filter((el) => el.getBoundingClientRect().width > 4);
  const out = { measured: 0, below: [], worst: null };
  for (const el of nodes.slice(0, 80)) {
    el.focus();
    if (!el.matches(":focus-visible")) continue;
    const cs = getComputedStyle(el);
    const bg = behind(el);
    /*
     * **Never look at only one layer.** A Tailwind ring is two layers — an offset layer
     * plus the ring layer — and the offset layer is **deliberately the same colour as the
     * ground** (hence contrast 1.00). Taking only the first layer flags every healthy
     * ring as a violation. Announcing focus needs only one visible layer, so the verdict
     * uses **the most visible layer.**
     */
    // An outline set off from the control by its offset sits on the parent's ground, not the control's.
    const candidates = [];
    if (cs.outlineStyle !== "none") {
      const o = parse(cs.outlineColor);
      const offsetGround = parseFloat(cs.outlineOffset) > 0 && el.parentElement ? behind(el.parentElement) : bg;
      if (o && parseFloat(cs.outlineWidth) > 0) candidates.push([o, offsetGround]);
    }
    for (const layer of cs.boxShadow.split(/,(?![^(]*\\))/)) {
      const c = parse(layer);
      const geom = layer.replace(/rgba?\\([^)]*\\)/, "");
      if (c && c[3] > 0.01 && /[1-9]/.test(geom)) candidates.push([c, bg]);
    }
    if (candidates.length === 0) continue;
    let r = 0;
    for (const [c, ground] of candidates) {
      const a = c[3];
      const comp = [0, 1, 2].map((i) => Math.round(c[i] * a + ground[i] * (1 - a)));
      r = Math.max(r, ratio(comp, ground));
    }
    out.measured += 1;
    if (out.worst === null || r < out.worst) out.worst = r;
    if (r < 3) {
      // So the next person can find an unnamed element too — without a testid, point at it by text or class.
      const label = el.getAttribute("data-testid")
        || (el.textContent || "").replace(/\\s+/g, " ").trim().slice(0, 20)
        || el.tagName + "." + String(el.className).slice(0, 40);
      out.below.push(label + " " + r.toFixed(2) + " (background " + bg.join(",") + ")");
    }
  }
  return out;
})()`;

test("the focus indicator is visible on every swept route", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 900 });
  await installDesktopRailRuntime(page);
  await mountDesktopVault(page, "ko");
  for (const route of ROUTES) {
    await test.step(route, async () => {
      await visitInApp(page, `${route}?guides=off`);
      if (route === "/ko/docs/") {
        await expect(
          page.locator('[data-testid="map-documents-panel"] [data-docs-viewer]'),
        ).toBeVisible();
      }
      await waitForPageSettled(page);
      await page.evaluate(KILL_MOTION);
      // The folder was opened by a press, and a ring shows only to someone whose last input was a key.
      await page.keyboard.press("Tab");

      const got = (await page.evaluate(AUDIT)) as {
        measured: number;
        below: string[];
        worst: number | null;
      };

      // The denominator first — going green having measured nothing is this class of check's default failure.
      expect.soft(got.measured, `${route}: no focus indicator could be measured, so the check spins idle`).toBeGreaterThan(3);
      console.log(`[focus] ${route} measured ${got.measured} · lowest ${got.worst?.toFixed(2)}:1`);
      expect.soft(
        got.below,
        `${route}: the focus indicator is below ${FLOOR}:1 (alpha composited over the background) — ${got.below.join(" · ")}`,
      ).toEqual([]);
    });
  }
});
