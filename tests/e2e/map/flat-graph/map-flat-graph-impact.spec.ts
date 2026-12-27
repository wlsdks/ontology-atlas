import { expect, test, type Page } from "@playwright/test";

import "../../atlas-map-probe";
import { installDesktopRailRuntime } from "../../desktop-rail-arrival-harness";
import { waitForMapStill } from "../../settle";
import type { DialProbe } from "../../../../src/widgets/ontology-map/dial/dial-shapes";

test.use({ contextOptions: { reducedMotion: "no-preference" } });

/**
 * A chain of capabilities, each depending on the one before (`chain-1` on `chain-0`, ...), and one
 * capability in another domain depending on `chain-2`. Selecting `chain-0` reaches `chain-1` by its
 * own line; its impact reaches `chain-2` at distance 2, `chain-3` and `other-0` at 3, `chain-4` at 4.
 */
const CHAIN = 5;
const DEPENDS: readonly [string, string][] = [
  ...Array.from({ length: CHAIN - 1 }, (_, i): [string, string] => [`chain-${i + 1}`, `chain-${i}`]),
  ["other-0", "chain-2"],
];
const DOMAINS: Record<string, number> = { chain: CHAIN, other: 2, rest: 2 };
/** Each impact hop past the selection's own line, by the distance of the concept that depends. */
const HOPS: Record<string, number> = { "chain-2>chain-1": 2, "chain-3>chain-2": 3, "other-0>chain-2": 3, "chain-4>chain-3": 4 };

function generatedVault(): Record<string, string> {
  const files: Record<string, string> = {};
  const body = (title: string) => `\n# ${title}\n\n${title} keeps one boundary of the product honest.\n`;
  files["atlas.md"] = `---\nkind: project\ntitle: Atlas\nslug: atlas\ndomains: [${Object.keys(DOMAINS).map((d) => `domains/${d}`).join(", ")}]\n---\n${body("Atlas")}`;
  for (const [name, count] of Object.entries(DOMAINS)) {
    const capabilities = Array.from({ length: count }, (_, c) => `capabilities/${name}-${c}`);
    files[`domains/${name}.md`] = `---\nkind: domain\ntitle: ${name}\ncapabilities: [${capabilities.join(", ")}]\n---\n${body(name)}`;
    for (let c = 0; c < count; c += 1) {
      const slug = `${name}-${c}`;
      const needs = DEPENDS.filter(([from]) => from === slug).map(([, to]) => `capabilities/${to}`);
      files[`capabilities/${slug}.md`] = `---\nkind: capability\ntitle: ${name} step ${c}\ndomain: domains/${name}\n${needs.length ? `depends_on: [${needs.join(", ")}]\n` : ""}---\n${body(`${name} step ${c}`)}`;
    }
  }
  return files;
}

/** 5x the designed spread (`FLAT_MOTION.impactSpreadMs`, 1.2 s). */
const IMPACT_LANDS_WITHIN_MS = 6_000;

interface ImpactSample { t: number; selected: string | null; impact: DialProbe["impact"]; indirect: { key: string }[] }
type SampleWindow = Window & { __impactSamples: ImpactSample[] | null };

async function openVault(page: Page): Promise<void> {
  await installDesktopRailRuntime(page, generatedVault(), undefined, { replaceFixture: true });
  // Each frame's impact and its indirect lines, once a test starts sampling.
  await page.addInitScript(() => {
    const w = window as unknown as SampleWindow;
    w.__impactSamples = null;
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => raf((t) => {
      callback(t);
      const probe = window.__atlasMap;
      if (w.__impactSamples === null || !probe?.dial) return;
      const dial = probe.dial();
      if (!dial.owns) return;
      w.__impactSamples.push({
        t: performance.now(), selected: probe.selection().nodeId, impact: dial.impact,
        indirect: dial.strips.filter((s) => s.flowKey.startsWith("indirect:")).map((s) => ({ key: s.flowKey })),
      });
    });
  });
  await page.goto("/en/?guides=off&e2e=1", { waitUntil: "networkidle" });
  await page.getByTestId("first-run-open").click();
  const marks = Object.keys(DOMAINS).length + Object.values(DOMAINS).reduce((a, b) => a + b, 0);
  await page.waitForFunction((count) => {
    const dial = window.__atlasMap?.dial?.() as DialProbe | undefined;
    const drawn = window.__atlasMap?.nodes().filter((n) => n.kind === "domain" || n.kind === "capability").length;
    return dial?.owns === true && dial.placement.state === "settled" && drawn === count && document.querySelector("[data-vault-load-progress]") === null;
  }, marks, { timeout: 120_000 });
  await waitForMapStill(page);
}

const slugOf = (id: string) => /[^/:]+$/.exec(id)?.[0] ?? id;
/** `indirect:<from>><to>` as `<from slug>><to slug>`. */
const hopOf = (key: string) => key.slice("indirect:".length).split(">").map(slugOf).join(">");

async function nodeNamed(page: Page, kind: string, slug: string): Promise<{ id: string; x: number; y: number }> {
  const node = await page.evaluate(({ kind: k, slug: s }) => window.__atlasMap!.nodes().find((n) => n.kind === k && /[^/:]+$/.exec(n.id)?.[0] === s), { kind, slug });
  if (!node) throw new Error(`no ${kind} ${slug} on the map`);
  const box = (await page.getByTestId("ontology-map-canvas").boundingBox())!;
  return { id: node.id, x: box.x + node.x, y: box.y + node.y };
}

const startSampling = (page: Page) => page.evaluate(() => {
  (window as unknown as SampleWindow).__impactSamples = [];
  return performance.now();
});
const samples = (page: Page) => page.evaluate(() => (window as unknown as SampleWindow).__impactSamples ?? []);
const dialNow = (page: Page) => page.evaluate(() => window.__atlasMap!.dial!() as DialProbe);
const keyShapes = (page: Page) => page.getByTestId("topology-flat-key").locator("[data-key-shape]").evaluateAll((entries) => entries.map((e) => e.getAttribute("data-key-shape")));

test.use({ viewport: { width: 1440, height: 900 } });

test("selecting a capability lights what its change reaches, hop by hop, in the reach ink, and the key names it", async ({ page }) => {
  test.setTimeout(180_000);
  await page.clock.install();
  await openVault(page);
  const chain0 = await nodeNamed(page, "capability", "chain-0");
  await page.mouse.move(chain0.x, chain0.y);
  await waitForMapStill(page);
  // On the page's own clock every frame is 16 ms: a real one longer than a hop draws two hops at once.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1_000));
  const since = await startSampling(page);
  await page.mouse.click(chain0.x, chain0.y);
  await expect.poll(async () => {
    await page.clock.runFor(16);
    return (await dialNow(page)).impact;
  }).toEqual({ focusId: chain0.id, countAt: [1, 1, 2, 1] });
  await page.clock.runFor(IMPACT_LANDS_WITHIN_MS);
  await page.clock.resume();
  await waitForMapStill(page);

  const dial = await dialNow(page);
  const indirect = dial.strips.filter((s) => s.flowKey.startsWith("indirect:"));
  expect(new Set(indirect.map((s) => hopOf(s.flowKey))), "one line per hop past the selection's own").toEqual(new Set(Object.keys(HOPS)));
  const direct = dial.strips.find((s) => s.flowKey.startsWith("neededBy:"));
  expect(direct, "the selection keeps its own needed-by line").toBeDefined();
  expect(new Set(indirect.map((s) => s.ink)), "every hop draws in the reach ink of the direct needed-by line").toEqual(new Set([direct!.ink]));
  const widthAt = (hop: string) => indirect.find((s) => hopOf(s.flowKey) === hop)!.widthPx;
  expect(widthAt("chain-2>chain-1")).toBeGreaterThan(widthAt("chain-3>chain-2"));
  expect(widthAt("chain-3>chain-2")).toBeGreaterThan(widthAt("chain-4>chain-3"));
  expect(widthAt("chain-2>chain-1"), "a hop draws thinner than the selection's own line").toBeLessThan(direct!.widthPx);
  expect(await keyShapes(page)).toContain("indirect");

  // The light arrives hop by hop.
  const frames = (await samples(page)).filter((s) => s.t > since);
  const firstSeen = new Map<string, number>();
  for (const frame of frames) for (const line of frame.indirect) if (!firstSeen.has(hopOf(line.key))) firstSeen.set(hopOf(line.key), frame.t);
  expect(firstSeen.size).toBe(Object.keys(HOPS).length);
  expect(firstSeen.get("chain-2>chain-1")!).toBeLessThan(firstSeen.get("chain-3>chain-2")!);
  expect(firstSeen.get("chain-3>chain-2")!).toBeLessThan(firstSeen.get("chain-4>chain-3")!);
  const clickedAt = frames.find((s) => s.selected === chain0.id)!.t;
  console.log(`[flat-impact] last hop began ${Math.round(firstSeen.get("chain-4>chain-3")! - clickedAt)} ms after the selection drew`);
  expect(firstSeen.get("chain-4>chain-3")! - clickedAt).toBeLessThan(IMPACT_LANDS_WITHIN_MS);

  await page.keyboard.press("Escape");
  await page.waitForFunction(() => window.__atlasMap!.selection().nodeId === null);
  await waitForMapStill(page);
  const after = await dialNow(page);
  expect(after.impact, "a deselected map lights no impact").toBeNull();
  expect(after.strips.filter((s) => s.flowKey.startsWith("indirect:"))).toEqual([]);
});

test("a hover and a domain selection light no impact", async ({ page }) => {
  test.setTimeout(180_000);
  await openVault(page);
  const chain0 = await nodeNamed(page, "capability", "chain-0");
  await page.mouse.move(chain0.x, chain0.y);
  await page.waitForFunction((id) => window.__atlasMap!.hover() === id, chain0.id);
  await waitForMapStill(page);
  const hovered = await dialNow(page);
  expect(hovered.impact, "a hover lights its own lines alone").toBeNull();
  expect(hovered.strips.filter((s) => s.flowKey.startsWith("indirect:"))).toEqual([]);
  expect(hovered.strips.some((s) => s.flowKey.startsWith("neededBy:")), "the hover draws its own needed-by line").toBe(true);
  expect(await keyShapes(page)).not.toContain("indirect");

  const domain = await nodeNamed(page, "domain", "chain");
  await page.mouse.click(domain.x, domain.y);
  await page.waitForFunction((id) => window.__atlasMap!.selection().nodeId === id, domain.id);
  await waitForMapStill(page);
  const selected = await dialNow(page);
  expect(selected.impact, "a domain selection keeps its domain reach").toBeNull();
  expect(selected.strips.filter((s) => s.flowKey.startsWith("indirect:"))).toEqual([]);
});

test("under reduced motion the whole impact lands on its first frame", async ({ page }) => {
  test.setTimeout(180_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openVault(page);
  const chain0 = await nodeNamed(page, "capability", "chain-0");
  const since = await startSampling(page);
  await page.mouse.click(chain0.x, chain0.y);
  await page.waitForFunction((id) => window.__atlasMap!.selection().nodeId === id, chain0.id);
  await expect.poll(async () => (await dialNow(page)).impact?.focusId ?? null, { timeout: 10_000 }).toBe(chain0.id);
  await waitForMapStill(page);
  const first = (await samples(page)).find((s) => s.t > since && s.impact !== null);
  expect(first, "a frame drew the impact").toBeDefined();
  expect(new Set(first!.indirect.map((l) => hopOf(l.key))), "every hop is on the first frame that lights the impact").toEqual(new Set(Object.keys(HOPS)));
});
