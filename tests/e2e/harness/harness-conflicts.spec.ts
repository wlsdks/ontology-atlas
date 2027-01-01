import { expect, test, type Page } from "@playwright/test";

import type {
  ComparedBranch,
  ConflictFile,
  ConflictPair,
  ConflictSide,
  HarnessConflictsRead,
} from "../../../src/shared/lib/harness-conflicts/tauri-harness-conflicts";
import { boardAnswer } from "../../helpers/work-status-answers";
import { fakeOperations } from "../fake-operations";
import { HARNESS_SOURCE_ROOT, installHarnessRuntime, mountHarnessVault } from "../harness-tab-fixture";
import { waitForAnimationsDone } from "../settle";
import { narrowPageTo, NARROWEST_PAGE, pastThePage } from "../pages-fold/narrow-page";
import { innerScrollers, listScroller } from "./harness-pane-scroll";
import { main, row } from "../work-status-bridge";
import en from "../../../messages/en/harnessConflicts.json" with { type: "json" };
import ko from "../../../messages/ko/harnessConflicts.json" with { type: "json" };

/**
 * **Harness › Conflicts against a faked bridge.**
 *
 * The page knows only what `harness_conflicts_read` answers, so the fake holds one answer a spec
 * swaps, and a fingerprint it moves when a session would have committed. The page may start one
 * comparison in ten seconds, so a spec jumps the page's clock instead of waiting.
 */

const SHOTS = process.env.HARNESS_SHOTS;
const READ_INTERVAL_MS = 10_000;
/** Past the interval and one look at the fingerprint. */
const NEXT_READ_MS = READ_INTERVAL_MS + 5_000;
const NOW = Date.now();
const COPY = { en, ko } as const;
type Locale = keyof typeof COPY;

const side = (branch: string, patch: Partial<ConflictSide> = {}): ConflictSide => ({
  branch,
  path: `/Users/probe/storefront/.claude/worktrees/${branch.replace(/\W+/g, "-")}`,
  head: "4be19ac",
  committedAtMs: NOW - 600_000,
  agent: null,
  inProgress: false,
  uncommittedFiles: 0,
  ...patch,
});

const file = (path: string, patch: Partial<ConflictFile> = {}): ConflictFile => ({
  path,
  kind: "text",
  hunks: [],
  morePlaces: [],
  commitsA: [{ hash: "4be19ac", subject: "feat(cart): keep the coupon when the cart is merged" }],
  commitsB: [{ hash: "c07d2e1", subject: "fix(cart): drop expired coupons before the total" }],
  ...patch,
});

/** What `src-tauri/crates/worktree-conflicts` sends of one text and of one file; the rest it counts. */
const LINES_PER_TEXT = 40;
const PLACES_PER_FILE = 20;

/** A file as the engine sends it: every text and the list of places cut at its limits. */
const colliding = (path: string, places: { lineA: number; lineB: number; a: string[]; b: string[]; before: string[] }[]): ConflictFile => {
  const past = (lines: string[]) => Math.max(0, lines.length - LINES_PER_TEXT);
  return file(path, {
    hunks: places.slice(0, PLACES_PER_FILE).map(({ lineA, lineB, a, b, before }) => ({
      lineA,
      lineB,
      a: a.slice(0, LINES_PER_TEXT),
      b: b.slice(0, LINES_PER_TEXT),
      before: before.slice(0, LINES_PER_TEXT),
      moreA: past(a),
      moreB: past(b),
      moreBefore: past(before),
    })),
    morePlaces: places.slice(PLACES_PER_FILE).map(({ lineA, lineB }) => ({ lineA, lineB })),
  });
};

const COUPON = colliding("src/features/cart/lib/cart-total.ts", [
  {
    lineA: 12,
    lineB: 12,
    a: ["import { mergeCoupons } from '@cart/merge-coupons';", "", "export function cartTotal(cart: Cart, saved: Cart | null) {", "  const coupons = mergeCoupons(cart.coupons, saved?.coupons ?? []);"],
    b: ["import { isExpired } from '@cart/coupon-dates';", "", "export function cartTotal(cart: Cart, now: Date) {", "  const coupons = cart.coupons.filter((coupon) => !isExpired(coupon, now));"],
    before: ["export function cartTotal(cart: Cart) {", "  const coupons = cart.coupons;"],
  },
  {
    lineA: 48,
    lineB: 51,
    a: Array.from({ length: 46 }, (_, index) => `  lines.push(format(cart.items[${index}], locale));`),
    b: ["  return sum(lines);"],
    before: [],
  },
]);

const pair = (a: ConflictSide, b: ConflictSide, files: ConflictFile[], patch: Partial<ConflictPair> = {}): ConflictPair => ({
  id: `${a.branch}|${b.branch}`,
  a,
  b,
  bIsBase: false,
  quiet: [],
  files,
  ...patch,
});

const A = side("feat/cart-merge", { agent: "claudeCode" });
const B = side("fix/coupon-dates", { head: "c07d2e1", agent: "codex" });
const BASE = side("main", { path: null, head: "e5529af" });
const COLLIDING = pair(A, B, [COUPON]);

/** A compared branch as Rust sends it, from the side's worktree; Workshop knows no folder for a detached one. */
const compared = ({ branch, path, agent }: ConflictSide, ahead = 2): ComparedBranch => ({ branch, path, agent, ahead });

type Answer = HarnessConflictsRead | "reject";
type Read = Extract<HarnessConflictsRead, { state: "read" }>;

const read = (patch: Partial<Read> = {}): Read => ({
  state: "read",
  readAtMs: NOW,
  base: "main",
  branches: 3,
  compared: [compared(A, 3), compared(B, 1), compared(side("docs/returns"))],
  pairs: [],
  clean: [],
  untried: [],
  ...patch,
});

/** What the board's fingerprint counts: each commit raises it, over every test of this worker. */
let boardVersion = 1;

/** Layers the Conflicts and Workshop commands over the harness runtime; installed after it, so it wraps its invoke. */
async function installConflicts(page: Page, answer: Answer): Promise<void> {
  await page.addInitScript(
    ({ answer: first }) => {
      type Internals = { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
      const internals = (window as unknown as { __TAURI_INTERNALS__: Internals }).__TAURI_INTERNALS__;
      const inner = internals.invoke.bind(internals);
      const state = { answer: first as unknown, reads: [] as unknown[], hold: false };
      (window as unknown as { __conflicts: typeof state }).__conflicts = state;
      internals.invoke = (command, args = {}) => {
        switch (command) {
          case "harness_conflicts_read":
            state.reads.push(args);
            if (state.hold) return new Promise(() => undefined);
            return state.answer === "reject" ? Promise.reject("source-root-not-granted") : Promise.resolve(structuredClone(state.answer));
          default:
            return inner(command, args);
        }
      };
    },
    { answer },
  );
  await fakeOperations(page, {
    work_status_fingerprint: () => `v${boardVersion}`,
    work_status_read: () => boardAnswer({ root: HARNESS_SOURCE_ROOT, repository: "storefront", host: "github.com", worktrees: [main, row("feat/cart-merge"), row("fix/coupon-dates")] }),
  });
}

const address = (locale: Locale) => `/${locale}/architecture/?view=conflicts`;

async function open(page: Page, answer: Answer, { locale = "en" as Locale, path = address(locale) } = {}) {
  await page.clock.install();
  await installHarnessRuntime(page);
  await installConflicts(page, answer);
  await mountHarnessVault(page);
  await page.goto(path);
}

/** A session committed: the next answer is `answer`, and the fingerprint moved. */
async function commit(page: Page, answer: Answer) {
  await page.evaluate((next) => {
    (window as unknown as { __conflicts: { answer: unknown } }).__conflicts.answer = next;
  }, answer);
  boardVersion += 1;
  await page.clock.runFor(NEXT_READ_MS);
}

const reads = (page: Page) => page.evaluate(() => (window as unknown as { __conflicts: { reads: unknown[] } }).__conflicts.reads);

const tab = (page: Page) => page.locator("#harness-tab-conflicts");
const view = (page: Page) => page.getByTestId("harness-conflicts");
const title = (page: Page) => page.getByTestId("harness-conflicts-title");
const again = (page: Page) => page.getByTestId("harness-conflicts-again");

/** A message with its simple `{name}` values filled in; the plural ones are written out where they are used. */
const fill = (text: string, values: Record<string, string>) => text.replace(/\{(\w+)\}/g, (whole, name: string) => values[name] ?? whole);

/** The app is dark only. `end` also captures the bottom of the page. */
async function shot(page: Page, name: string, { end = false } = {}) {
  if (!SHOTS) return;
  const path = `${SHOTS}/${name}-${page.viewportSize()?.width}`;
  await waitForAnimationsDone(page.locator("body"));
  await page.screenshot({ path: `${path}.png` });
  if (!end) return;
  const scroller = await listScroller(page);
  await scroller.evaluate((node) => node.scrollTo(0, node.scrollHeight));
  await page.screenshot({ path: `${path}-end.png` });
  await scroller.evaluate((node) => node.scrollTo(0, 0));
}

/** The map of many branches scrolls by itself, by this class. */
const MAP_SCROLLER = "max-h-[55%]";

/** Only the page and its map scroll, and nothing runs past the window's right edge. */
async function expectOneScroller(page: Page) {
  const others = (await innerScrollers(page)).filter((scroller) => !scroller.includes(MAP_SCROLLER));
  expect(others).toEqual([]);
  const overflow = await page.getByTestId("harness-scroll").evaluate((root) => root.scrollWidth - root.clientWidth);
  expect(overflow, "nothing runs past the right edge").toBeLessThanOrEqual(1);
}

const WIDTHS = [1512, 1440, 1040] as const;

test.describe("harness conflicts", () => {
  test.use({ colorScheme: "dark" });

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 948 });
  });

  test("draws its tab last with the count and a dot only once the first answer names two worktrees", async ({ page }) => {
    await open(page, read({ pairs: [COLLIDING, pair(side("chore/old-icons"), B, [COUPON], { quiet: ["chore/old-icons"] })] }), { path: "/en/architecture/" });
    await expect(tab(page)).toBeVisible({ timeout: 30_000 });
    expect(await page.getByTestId("harness-views").getByRole("tab").last().getAttribute("id")).toBe("harness-tab-conflicts");
    // The pair nobody works on is drawn, and stays out of the count.
    await expect(tab(page)).toHaveAccessibleName("Conflicts 1, pair conflicts");
    await tab(page).click();
    await expect(page).toHaveURL(/view=conflicts/);
    await expect(title(page)).toContainText("2 pairs of branches conflict");
    const quiet = page.getByRole("button", { name: fill(en.pair.quiet, { branches: "chore/old-icons" }) });
    await expect(quiet).toContainText(en.map.idle);
    await expect(page.getByTestId("harness-conflicts-pair")).toHaveCount(2);
  });

  test("says it is comparing once the first read outlasts a moment, with no count", async ({ page }) => {
    await page.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => {
        (window as unknown as { __conflicts?: { hold: boolean } }).__conflicts!.hold = true;
      });
    });
    await open(page, read());
    await expect(page.getByTestId("harness-conflicts-reading")).toHaveText(en.status.reading, { timeout: 30_000 });
    await expect(tab(page)).toHaveCount(0);
  });

  test("branches are compared once Work's Worktrees is open, and the count there opens Conflicts", async ({ page }) => {
    await open(page, read({ pairs: [COLLIDING] }), { path: "/en/work-status/" });
    await expect(page.getByTestId("work-list")).toBeVisible({ timeout: 30_000 });
    expect(await reads(page)).toHaveLength(0);
    await page.getByTestId("work-worktrees").click();
    const link = page.getByTestId("work-status-conflicts");
    await expect(link).toHaveText("1 conflict", { timeout: 30_000 });
    await shot(page, "workshop");
    await link.click();
    await expect(page).toHaveURL(/view=conflicts/);
    await expect(title(page)).toContainText("1 pair of branches conflicts");
  });

  test("Work's Worktrees says nothing when no pair conflicts", async ({ page }) => {
    await open(page, read(), { path: "/en/work-status/?view=worktrees" });
    await expect(page.getByTestId("board-list")).toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => (await reads(page)).length).toBeGreaterThan(0);
    await expect(page.getByTestId("work-status-conflicts")).toHaveCount(0);
  });

  /** A file without lines says why, once its tab is pressed; then the first is chosen again. */
  async function eachFileSaysWhy(page: Page, copy: (typeof COPY)[Locale]) {
    const sentences: Record<string, string> = {
      "legacy-total.ts": fill(copy.file.deleted, { branch: "기능/쿠폰-날짜", other: "feat/cart-merge" }),
      "cart-empty.png": copy.file.binary,
      "returns.md": copy.file.otherName,
      "pnpm-lock.yaml": copy.file.ownProgram,
      ".env.local": copy.file.hidden,
      "catalog.json": copy.file.tooLarge,
    };
    const tabs = page.getByTestId("harness-conflicts-file-tab");
    for (const [name, sentence] of Object.entries(sentences)) {
      await tabs.filter({ hasText: name }).click();
      await expect(page.getByTestId("harness-conflicts-file")).toContainText(sentence);
    }
    await tabs.first().click();
  }

  /** Each row of the spec's States, and the strings a person must see for it. */
  const STATES: readonly { name: string; answer: Answer; words: (copy: (typeof COPY)[Locale]) => string[]; action?: "again" | "copy" }[] = [
    { name: "one-worktree", answer: { state: "oneWorktree" }, words: (copy) => [copy.one.title, copy.one.body] },
    {
      name: "none",
      answer: read(),
      words: (copy) => [
        copy.none.title,
        copy === COPY.en ? "All 3 branches merge into main without a conflict." : "브랜치 3개 모두 main까지 충돌 없이 머지돼요.",
        fill(copy.compared.clean, { base: "main" }),
      ],
      action: "again",
    },
    {
      name: "clean",
      answer: read({ clean: [{ id: "c", a: "feat/cart-merge", b: "docs/returns", files: ["docs/returns.md"] }] }),
      words: (copy) => [copy.none.title, copy === COPY.en ? "1 file in common" : "같은 파일 1개", copy.shared.head, copy.shared.line, "docs/returns.md"],
      action: "again",
    },
    {
      name: "collision",
      answer: read({
        branches: 4,
        compared: ["feat/cart-merge", "기능/쿠폰-날짜", "chore/old-icons", "docs/returns"].map((name) => compared(side(name))),
        pairs: [
          pair(
            side("feat/cart-merge", { agent: "claudeCode", uncommittedFiles: 2 }),
            side("기능/쿠폰-날짜", { inProgress: true }),
            [
              COUPON,
              file("src/features/cart/legacy-total.ts", { kind: "deletedByB" }),
              file("public/cart-empty.png", { kind: "binary" }),
              file("docs/notes/returns.md", { kind: "otherName" }),
              file("pnpm-lock.yaml", { kind: "ownProgram" }),
              file(".env.local", { kind: "hidden" }),
              file("data/catalog.json", { kind: "tooLarge" }),
            ],
          ),
          pair(side("feat/cart-merge", { agent: "claudeCode" }), BASE, [COUPON], { bIsBase: true }),
          pair(side("chore/old-icons"), side("docs/returns"), [COUPON], { quiet: ["chore/old-icons", "docs/returns"] }),
        ],
        clean: [{ id: "c", a: "docs/returns", b: "기능/쿠폰-날짜", files: ["docs/returns.md"] }],
        untried: [
          { id: "u", a: "feat/address-form", b: "docs/returns", files: ["README.md"], reason: "uncommitted", branch: "feat/address-form" },
          { id: "l", a: "chore/old-icons", b: "기능/쿠폰-날짜", files: ["README.md"], reason: "limit", branch: null },
          { id: "f", a: "chore/old-icons", b: "main", files: [], reason: "failed", branch: null },
        ],
      }),
      words: (copy) => [
        copy === COPY.en ? "Whichever merges second has to fix it." : "나중에 머지하는 쪽이 고쳐야 해요.",
        fill(copy.holder.live, { tool: "Claude Code" }),
        copy.side.inProgress,
        copy.hunk.before,
        copy.map.idle,
        copy.untried.uncommitted,
        copy === COPY.en ? "1 pair waits for a later comparison." : "1쌍은 아직 비교할 차례가 오지 않았어요.",
        copy === COPY.en ? "2 pairs were not compared." : "2쌍은 비교하지 못했어요.",
      ],
      action: "copy",
    },
    {
      name: "waiting",
      answer: read({
        branches: 40,
        untried: Array.from({ length: 620 }, (_, index) => ({ id: `w${index}`, a: `feat/${index}`, b: "main", files: [], reason: "limit" as const, branch: null })),
      }),
      words: (copy) => [copy.none.soFar, copy.untried.waiting, copy === COPY.en ? "616 more branches" : "그 밖의 브랜치 616개", copy === COPY.en ? "620 pairs wait for a later comparison." : "620쌍은 아직 비교할 차례가 오지 않았어요."],
      action: "again",
    },
    { name: "old-git", answer: { state: "oldGit", version: "2.37.1" }, words: (copy) => [copy.oldGit.title, fill(copy.oldGit.body, { version: "2.37.1" })], action: "again" },
    { name: "no-base", answer: { state: "noBase", repository: "storefront" }, words: (copy) => [copy.noBase.title, fill(copy.noBase.body, { repository: "storefront" })], action: "again" },
    { name: "failed", answer: { state: "failed", repository: "storefront" }, words: (copy) => [copy.failed.title, fill(copy.failed.body, { repository: "storefront" })], action: "again" },
  ];
  for (const locale of ["en", "ko"] as const) {
    test(`each state says its words and its next action in ${locale} at 1512, 1440 and 1040`, async ({ page }) => {
      test.slow();
      await open(page, STATES[0].answer, { locale });
      for (const [index, state] of STATES.entries()) {
        await test.step(state.name, async () => {
          if (index > 0) await commit(page, state.answer);
          for (const words of state.words(COPY[locale])) await expect(view(page)).toContainText(words, { timeout: 30_000 });
          if (state.action === "again") await expect(again(page)).toHaveText(COPY[locale].status.again);
          if (state.action === "copy") {
            await expect(page.getByTestId("harness-conflicts-copy-a")).toHaveAccessibleName(fill(COPY[locale].copy.action, { branch: "feat/cart-merge" }));
            await expect(page.getByTestId("harness-conflicts-copy-b")).toHaveAccessibleName(fill(COPY[locale].copy.action, { branch: "기능/쿠폰-날짜" }));
            await eachFileSaysWhy(page, COPY[locale]);
          }
          for (const width of WIDTHS) {
            await page.setViewportSize({ width, height: 948 });
            await expectOneScroller(page);
            await shot(page, `${state.name}-${locale}`, { end: state.name === "collision" });
          }
        });
      }
    });
  }

  test("beside the agent panel the two sides stand one over the other, and nothing runs past the page", async ({ page }) => {
    await open(page, read({ pairs: [COLLIDING] }));
    const sides = page.getByTestId("harness-conflicts-side");
    await expect(sides).toHaveCount(2, { timeout: 30_000 });
    const tops = () => sides.evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().top)));
    const [left, right] = await tops();
    expect(left).toBe(right);
    await narrowPageTo(page, NARROWEST_PAGE);
    await expect.poll(async () => (await tops())[1]! > (await tops())[0]!).toBe(true);
    const firstCode = await page.getByTestId("harness-conflicts-place").first().evaluate((node) => Math.round(node.getBoundingClientRect().top));
    expect(firstCode, "a side's own lines follow its name").toBeLessThan((await tops())[1]!);
    expect(await pastThePage(page)).toEqual([]);
    await shot(page, "narrow");
  });

  /** Labels a line of the map runs over: sampled along each line, against each label's box. */
  const linesOverLabels = (page: Page) =>
    page.getByTestId("harness-conflicts-map").evaluate((map) => {
      const labels = [...map.querySelectorAll<HTMLElement>("[data-map-label]")].map((label) => ({ id: label.dataset.mapLabel, box: label.getBoundingClientRect() }));
      const over = new Set<string>();
      for (const path of map.querySelectorAll<SVGPathElement>("path[data-line]")) {
        const toScreen = path.getScreenCTM()!;
        for (let at = 0; at <= path.getTotalLength(); at += 2) {
          const { x, y } = path.getPointAtLength(at).matrixTransform(toScreen);
          for (const { id, box } of labels) if (!id!.endsWith("|main") && x > box.left && x < box.right && y > box.top && y < box.bottom) over.add(`${path.dataset.line} over ${id}`);
        }
      }
      return [...over];
    });

  const between = (a: string, b: string, path: string, more = 0) =>
    pair(side(a, { agent: "claudeCode" }), side(b, { agent: b === "main" ? null : "codex", path: b === "main" ? null : `/w/${b}` }), [{ ...COUPON, path }, ...Array.from({ length: more }, (_, index) => file(`src/checkout/part-${index}.ts`, { kind: "binary" }))], { bIsBase: b === "main" });
  const names = (...branches: string[]) => branches.map((branch) => compared(side(branch, { agent: branch.length % 3 === 0 ? "codex" : "claudeCode" })));
  const CLEAN = ["feat/order-partial-cancel", "fix/points-rounding", "feat/refund-date", "feat/gift-wrap", "docs/returns"];
  const MAPS: readonly { name: string; answer: Read; drawn: number }[] = [
    {
      name: "many",
      answer: read({ branches: 9, compared: names("feat/checkout-hold", "refactor/price-rules", "fix/coupon-dates", "feat/cart-merge", ...CLEAN), pairs: [between("feat/checkout-hold", "refactor/price-rules", "src/checkout/total.ts", 1), between("refactor/price-rules", "fix/coupon-dates", "src/cart/coupon.ts"), between("fix/coupon-dates", "feat/cart-merge", "src/cart/merge.ts")] }),
      drawn: 3,
    },
    { name: "one", answer: read({ branches: 3, compared: names("feat/checkout-hold", "refactor/price-rules", "docs/returns"), pairs: [between("feat/checkout-hold", "refactor/price-rules", "src/checkout/total.ts", 1)] }), drawn: 1 },
    {
      name: "against-four",
      answer: read({ branches: 7, compared: names("feat/checkout-hold", "docs/returns", "feat/gift-wrap"), pairs: ["refactor/price-rules", "fix/coupon-dates", "feat/cart-merge", "feat/order-partial-cancel-with-a-refund-by-line"].map((other, index) => between("feat/checkout-hold", other, `src/checkout/total-of-part-${index}.ts`, index)) }),
      drawn: 4,
    },
    {
      name: "with-base",
      answer: read({
        branches: 14,
        compared: names("refactor/orders-by-month", ...CLEAN, "docs/a", "docs/b", "docs/c", "docs/d"),
        pairs: [between("feat/checkout-hold", "refactor/price-rules", "src/checkout/total.ts", 1), between("feat/checkout-hold", "feat/order-hold", "src/orders/hold.ts"), between("refactor/orders-by-month", "main", "src/orders/orders.ts")],
        untried: [{ id: "u", a: "fix/address-form", b: "main", files: ["src/a.ts"], reason: "uncommitted", branch: "fix/address-form" }],
      }),
      drawn: 3,
    },
    {
      name: "calm",
      answer: read({ compared: names("feat/overview-shows-the-app", "feat/overview-small-windows", "fix/whole-app-qa-2-20-0"), clean: [{ id: "c", a: "feat/overview-shows-the-app", b: "feat/overview-small-windows", files: ["src/views/gateway/ui/Overview.tsx", "src/views/gateway/ui/overview.module.css", "messages/ko/overview.json"] }] }),
      drawn: 0,
    },
    { name: "calm-many", answer: read({ branches: 9, compared: names("feat/checkout-hold", "refactor/price-rules", "fix/coupon-dates", "feat/cart-merge", ...CLEAN) }), drawn: 0 },
  ];
  test("each conflict is drawn where its two lines meet, and no line runs over a file's name", async ({ page }) => {
    test.slow();
    await open(page, MAPS[0].answer, { locale: "ko" });
    for (const [index, { name, answer, drawn }] of MAPS.entries()) {
      await test.step(name, async () => {
        if (index > 0) await commit(page, answer);
        await expect(page.getByTestId("harness-conflicts-pair")).toHaveCount(drawn, { timeout: 30_000 });
        for (const width of [1440, 1040]) {
          await page.setViewportSize({ width, height: 900 });
          await waitForAnimationsDone(page.locator("body"));
          await expect.poll(() => linesOverLabels(page), name).toEqual([]);
          await expectOneScroller(page);
          await shot(page, `map-${name}`);
        }
      });
    }
  });

  test("the arrows walk the conflicts, Enter opens one, and the row at the end opens the other branches", async ({ page }) => {
    await open(page, MAPS[0].answer);
    const knots = page.getByTestId("harness-conflicts-pair");
    await expect(knots).toHaveCount(3, { timeout: 30_000 });
    await knots.first().focus();
    await page.keyboard.press("ArrowDown");
    await expect(knots.nth(1)).toBeFocused();
    await shot(page, "walked");
    await page.keyboard.press("Enter");
    await expect(knots.nth(1)).toHaveAttribute("aria-current", "true");
    await expect(page.getByTestId("harness-conflicts-file-tab")).toHaveText("src/cart/coupon.ts");
    await commit(page, MAPS[5].answer);
    await expect(page.getByTestId("harness-conflicts-branch")).toHaveCount(4);
    await page.getByTestId("harness-conflicts-rest").click();
    await expect(page.getByTestId("harness-conflicts-branch")).toHaveCount(9);
  });

  for (const reducedMotion of ["no-preference", "reduce"] as const) {
    test(`a branch that starts to conflict bends ${reducedMotion === "reduce" ? "at once with reduced motion" : "from its old end to the new one"}`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion });
      const [branch, other] = ["feat/checkout-hold", "refactor/price-rules"];
      await open(page, read({ branches: 2, compared: names(branch!, other!) }));
      await expect(page.getByTestId("harness-conflicts-branch")).toHaveCount(2, { timeout: 30_000 });
      // The page's clock runs many frames in one go, so each shape is caught as it is written.
      await page.evaluate(() => {
        const drawn = new Set<number>();
        const endOf = (shape: string) => Number(shape.split(" ").at(-1));
        // A label measured late draws the old lines once more.
        const old = new Set([...document.querySelectorAll("path[data-line]")].map((path) => endOf(path.getAttribute("d")!)));
        (window as unknown as { __endsY: Set<number> }).__endsY = drawn;
        const write = SVGPathElement.prototype.setAttribute;
        SVGPathElement.prototype.setAttribute = function (name, value) {
          if (name === "d" && this.dataset.line && !old.has(endOf(value))) drawn.add(endOf(value));
          write.call(this, name, value);
        };
      });
      await commit(page, read({ readAtMs: NOW + READ_INTERVAL_MS, branches: 2, compared: names(branch!, other!), pairs: [between(branch!, other!, "src/checkout/total.ts")] }));
      await expect(page.getByTestId("harness-conflicts-pair")).toHaveCount(1);
      const settledY = await page.getByTestId("harness-conflicts-map").evaluate((map) => Number(map.querySelector("path[data-line]")!.getAttribute("d")!.split(" ").at(-1)));
      const onTheWay = await page.evaluate((settled) => [...(window as unknown as { __endsY: Set<number> }).__endsY].filter((y) => y !== settled).length, settledY);
      if (reducedMotion === "reduce") expect(onTheWay).toBe(0);
      else expect(onTheWay, "ends drawn on the way").toBeGreaterThan(2);
    });
  }
});
