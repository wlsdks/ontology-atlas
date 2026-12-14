import { expect, test, type Page } from "@playwright/test";

import type {
  ComparedBranch,
  ConflictFile,
  ConflictPair,
  ConflictSide,
  HarnessConflictsRead,
} from "../../../src/shared/lib/harness-conflicts/tauri-harness-conflicts";
import { HARNESS_SOURCE_ROOT, installHarnessRuntime, mountHarnessVault } from "../harness-tab-fixture";
import { waitForAnimationsDone } from "../settle";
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
    a: ["import { mergeCoupons } from './merge-coupons';", "", "export function cartTotal(cart: Cart, saved: Cart | null) {", "  const coupons = mergeCoupons(cart.coupons, saved?.coupons ?? []);"],
    b: ["import { isExpired } from './coupon-dates';", "", "export function cartTotal(cart: Cart, now: Date) {", "  const coupons = cart.coupons.filter((coupon) => !isExpired(coupon, now));"],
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

/** Twenty-two places, two more than the engine sends with their lines. */
const LABELS = colliding(
  "src/features/cart/ui/cart-labels.ts",
  Array.from({ length: 22 }, (_, index) => ({
    lineA: index * 10 + 3,
    lineB: index * 10 + 5,
    a: [`  label${index}: 'Saved cart',`],
    b: [`  label${index}: 'Valid until',`],
    before: [`  label${index}: 'Cart',`],
  })),
);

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

/** Layers the Conflicts and Workshop commands over the harness runtime; installed after it, so it wraps its invoke. */
async function installConflicts(page: Page, answer: Answer): Promise<void> {
  await page.addInitScript(
    ({ answer: first, root, rows }) => {
      type Internals = { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
      const internals = (window as unknown as { __TAURI_INTERNALS__: Internals }).__TAURI_INTERNALS__;
      const inner = internals.invoke.bind(internals);
      const state = { answer: first as unknown, version: 1, reads: [] as unknown[], hold: false };
      (window as unknown as { __conflicts: typeof state }).__conflicts = state;
      internals.invoke = (command, args = {}) => {
        switch (command) {
          case "harness_conflicts_read":
            state.reads.push(args);
            if (state.hold) return new Promise(() => undefined);
            return state.answer === "reject" ? Promise.reject("source-root-not-granted") : Promise.resolve(structuredClone(state.answer));
          case "work_status_fingerprint":
            return Promise.resolve(`v${state.version}`);
          case "work_status_read":
            return Promise.resolve({ status: "ready", root, repository: "storefront", host: "github.com", baseBranch: "main", worktrees: rows });
          default:
            return inner(command, args);
        }
      };
    },
    { answer, root: HARNESS_SOURCE_ROOT, rows: [main, row("feat/cart-merge"), row("fix/coupon-dates")] },
  );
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
    const state = (window as unknown as { __conflicts: { answer: unknown; version: number } }).__conflicts;
    state.answer = next;
    state.version += 1;
  }, answer);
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
  const scroller = page.getByTestId("harness-scroll");
  await scroller.evaluate((node) => node.scrollTo(0, node.scrollHeight));
  await page.screenshot({ path: `${path}-end.png` });
  await scroller.evaluate((node) => node.scrollTo(0, 0));
}

/** The page body is the only scroller, and nothing runs past the window's right edge. */
async function expectOneScroller(page: Page) {
  const inner = await page.getByTestId("harness-scroll").evaluate((root) =>
    [...root.querySelectorAll<HTMLElement>("*")]
      .filter((node) => {
        const style = getComputedStyle(node);
        return (
          (/auto|scroll/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 1) ||
          (/auto|scroll/.test(style.overflowX) && node.scrollWidth > node.clientWidth + 1)
        );
      })
      .map((node) => node.className.toString().slice(0, 80)),
  );
  expect(inner).toEqual([]);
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
    // The pair nobody works on is listed, and stays out of the count.
    await expect(tab(page)).toHaveAccessibleName("Conflicts, 1 pair collides");
    await tab(page).click();
    await expect(page).toHaveURL(/view=conflicts/);
    await expect(title(page)).toContainText("2 pairs of branches collide");
    const quiet = page.getByTestId("harness-conflicts-quiet");
    await expect(quiet).toContainText(en.pair.quietTitle);
    await expect(quiet.getByTestId("harness-conflicts-pair")).toHaveCount(1);
    await expect(quiet).toContainText(fill(en.pair.quiet, { branches: "chore/old-icons" }));
  });

  test("draws no tab for one worktree, and an address naming it says why", async ({ page }) => {
    await open(page, { state: "oneWorktree" });
    await expect(title(page)).toContainText(en.one.title, { timeout: 30_000 });
    await expect(view(page)).toContainText(en.one.body);
    await expect(tab(page)).toHaveCount(0);
    await expect(again(page)).toHaveCount(0);
    // No tab is selected, and the keyboard still reaches the others.
    await expect(page.locator("#harness-tab-improve")).toHaveAttribute("tabindex", "0");
  });

  test("a refused first read draws no tab, since nothing says there is a second worktree", async ({ page }) => {
    await open(page, "reject", { path: "/en/architecture/?view=context" });
    await expect(page.getByTestId("harness-section")).toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => (await reads(page)).length).toBeGreaterThan(0);
    await expect(tab(page)).toHaveCount(0);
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

  test("copies each session its own note only on the press, and says where to paste it", async ({ page }) => {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    const lonely = side("docs/returns", { path: "/Users/probe/storefront-반품" });
    await open(page, read({ pairs: [pair(A, B, [COUPON, LABELS]), pair(lonely, A, [COUPON])] }));
    await expect(title(page)).toBeVisible({ timeout: 30_000 });
    await page.evaluate(() => navigator.clipboard.writeText("before the press"));
    await page.getByTestId("harness-conflicts-note-toggle").click();
    await expect(page.getByTestId("harness-conflicts-note-a")).toContainText("Another branch conflicts with yours, `feat/cart-merge`.");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("before the press");

    await page.getByTestId("harness-conflicts-copy-b").click();
    await expect(page.getByTestId("harness-conflicts-copied-b")).toHaveText("Copied. Paste it into the Codex session working on fix/coupon-dates.");
    await shot(page, "note-copied", { end: true });
    const note = await page.evaluate(() => navigator.clipboard.readText());
    expect(note).toContain("Another branch conflicts with yours, `fix/coupon-dates`. It is `feat/cart-merge`");
    expect(note).toContain("feat(cart): keep the coupon when the cart is merged");
    expect(note).not.toContain("fix(cart): drop expired coupons");
    expect(note).toMatch(/`src\/features\/cart\/ui\/cart-labels\.ts`: [\d, ]*205, 215\n/);

    // No agent works in the second pair's first folder, so the answer names the folder instead.
    await page.getByTestId("harness-conflicts-pair").nth(1).click();
    await page.getByTestId("harness-conflicts-copy-a").click();
    await expect(page.getByTestId("harness-conflicts-copied-a")).toHaveText("Copied. Start an agent in /Users/probe/storefront-반품 and paste it there.");
  });

  test("a pair that no longer collides leaves with one line, until the person leaves the tab", async ({ page }) => {
    await open(page, read({ pairs: [COLLIDING] }));
    await expect(title(page)).toContainText("1 pair of branches collides", { timeout: 30_000 });
    await commit(page, read());
    await expect(page.getByTestId("harness-conflicts-settled")).toHaveText("feat/cart-merge and fix/coupon-dates no longer collide.");
    // The tab lost its dot and narrowed; nothing is cut, so the strip fades no edge.
    await waitForAnimationsDone(page.locator("body"));
    await expect(page.getByTestId("harness-views").getByRole("tablist")).not.toHaveAttribute("data-edge-overflow", /./);
    await shot(page, "settled");
    await expect(title(page)).toContainText(en.none.title);
    await page.locator("#harness-tab-context").click();
    await tab(page).click();
    await expect(page.getByTestId("harness-conflicts-settled")).toHaveText("");
  });

  test("a worktree that went away takes its pair with it, and nothing says the branches stopped colliding", async ({ page }) => {
    await open(page, read({ pairs: [COLLIDING] }));
    await expect(title(page)).toContainText("1 pair of branches collides", { timeout: 30_000 });
    await commit(page, read({ branches: 1, compared: [compared(A)] }));
    await expect(title(page)).toContainText(en.none.title);
    await expect(page.getByTestId("harness-conflicts-settled")).toHaveText("");
  });

  test("shows eight lines of a long side, then every line the read sent and how many there are", async ({ page }) => {
    await open(page, read({ pairs: [COLLIDING] }));
    const all = page.getByTestId("harness-conflicts-show-all");
    await expect(all).toHaveCount(1, { timeout: 30_000 });
    await expect(page.getByTestId("harness-conflicts-file")).toContainText("First 8 of 46 lines");
    await expect(page.getByTestId("harness-conflicts-file")).not.toContainText("cart.items[8]");
    // The second place has no one text before both, so the page draws no empty block for it.
    await expect(page.getByTestId("harness-conflicts-place")).toHaveCount(2);
    await expect(page.getByTestId("harness-conflicts-file").getByText(en.hunk.before, { exact: true })).toHaveCount(1);
    await expect(page.getByTestId("harness-conflicts-file")).not.toContainText("0 lines");
    await all.click();
    const dialog = page.getByTestId("harness-conflicts-excerpt-dialog");
    await expect(dialog).toContainText("First 40 of 46 lines");
    await expect(dialog).toContainText("cart.items[39]");
    await shot(page, "show-all");
    await page.keyboard.press("Escape");
    await expect(all).toBeFocused();
  });

  test("a collision that moved to the base branch takes the pair's place and is never called settled", async ({ page }) => {
    await open(page, read({ pairs: [COLLIDING] }));
    await expect(title(page)).toBeVisible({ timeout: 30_000 });
    await commit(page, read({ branches: 1, compared: [compared(B)], pairs: [pair(B, BASE, [COUPON], { bIsBase: true })] }));
    await expect(page.getByTestId("harness-conflicts-pair")).toHaveText(/fix\/coupon-dates and main/);
    await expect(page.getByTestId("harness-conflicts-settled")).toHaveText("");
    await expect(view(page)).toContainText(fill(en.side.base, { base: "main" }));
    await expect(page.getByTestId("harness-conflicts-copy-a")).toBeVisible();
    await expect(page.getByTestId("harness-conflicts-copy-b")).toHaveCount(0);
    await shot(page, "base-branch");
  });

  test("a session that committed and still collides keeps its pair, its selection and the new lines", async ({ page }) => {
    const other = pair(side("docs/returns"), A, [file("docs/returns.md", { kind: "binary" })]);
    await open(page, read({ pairs: [COLLIDING, other] }));
    await expect(title(page)).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("harness-conflicts-pair").nth(1).click();
    await commit(page, read({ pairs: [COLLIDING, { ...other, files: [file("docs/refunds.md", { kind: "binary" })] }] }));
    await expect(page.getByTestId("harness-conflicts-file")).toContainText("docs/refunds.md");
    await expect(page.getByTestId("harness-conflicts-pair").nth(1)).toHaveAttribute("aria-current", "true");
  });

  test("starts at most one comparison in ten seconds", async ({ page }) => {
    await open(page, read({ pairs: [COLLIDING] }));
    await expect(title(page)).toBeVisible({ timeout: 30_000 });
    const before = (await reads(page)).length;
    for (let press = 0; press < 3; press += 1) await again(page).click();
    await expect(page.getByTestId("harness-conflicts-status")).toContainText(en.status.reading);
    expect((await reads(page)).length).toBe(before);
    await page.clock.runFor(READ_INTERVAL_MS);
    await expect(page.getByTestId("harness-conflicts-status")).not.toContainText(en.status.reading);
    const all = await reads(page);
    expect(all.length).toBe(before + 1);
    expect(all.at(-1)).toEqual({ repositoryPath: HARNESS_SOURCE_ROOT, again: true });
  });

  for (const cause of [
    { name: "a read that failed", answer: { state: "failed", repository: "storefront" } as const, words: en.failed.title },
    { name: "Git 2.37", answer: { state: "oldGit", version: "2.37.1" } as const, words: en.oldGit.title },
  ]) {
    test(`recovers from ${cause.name} on Compare again`, async ({ page }) => {
      await open(page, read({ pairs: [COLLIDING] }));
      await expect(title(page)).toBeVisible({ timeout: 30_000 });
      await commit(page, cause.answer);
      await expect(title(page)).toContainText(cause.words);
      await expect(view(page)).not.toContainText(en.none.title);
      if (cause.answer.state === "failed") {
        // The last result stays, named with its time.
        await expect(page.getByTestId("harness-conflicts-status")).toHaveText(/^Compared at \d/);
        await expect(page.getByTestId("harness-conflicts-pair")).toHaveCount(1);
        await shot(page, "failed-with-last");
      }
      await page.evaluate((next) => {
        (window as unknown as { __conflicts: { answer: unknown } }).__conflicts.answer = next;
      }, read({ pairs: [COLLIDING] }));
      await page.clock.runFor(READ_INTERVAL_MS);
      await again(page).click();
      await expect(title(page)).toContainText("1 pair of branches collides");
      await expect(again(page)).toBeFocused();
      await expect(page.getByTestId("harness-conflicts-pair")).toHaveCount(1);
    });
  }

  test("with no collision, lists who works where on each compared branch, and the time alone", async ({ page }) => {
    await open(page, read());
    await expect(title(page)).toContainText(en.none.title, { timeout: 30_000 });
    const rows = page.getByTestId("harness-conflicts-compared-row");
    await expect(rows).toHaveCount(3);
    await expect(rows.first()).toHaveAttribute("data-branch", A.branch);
    await expect(rows.first()).toContainText(A.path!);
    await expect(rows.first()).toContainText("Claude Code is at work here");
    await expect(rows.first()).toContainText("3 commits ahead");
    await expect(rows.nth(1)).toContainText("1 commit ahead");
    for (const row of await rows.all()) await expect(row).toContainText("No conflict with main");
    await expect(page.getByTestId("harness-conflicts-status")).toHaveText(/^Compared at \d/);
    await expect(view(page).locator('[data-state-dot="fine"]')).toHaveCount(0);
    // One branch was compared with the base branch alone.
    await commit(page, read({ branches: 1, compared: [compared(A)] }));
    await expect(view(page)).toContainText("1 branch was compared with main.");
    await expect(rows).toHaveCount(1);
  });

  test("a failure after a result without pairs never reads as no collision", async ({ page }) => {
    await open(page, read());
    await expect(title(page)).toContainText(en.none.title, { timeout: 30_000 });
    await commit(page, { state: "failed", repository: "storefront" });
    await expect(title(page)).toContainText(en.failed.title);
    await expect(view(page)).not.toContainText(en.none.title);
  });

  test("Workshop's header counts the pairs and opens the tab", async ({ page }) => {
    await open(page, read({ pairs: [COLLIDING] }), { path: "/en/work-status/" });
    const link = page.getByTestId("work-status-conflicts");
    await expect(link).toHaveText("1 conflict", { timeout: 30_000 });
    await shot(page, "workshop");
    await link.click();
    await expect(page).toHaveURL(/view=conflicts/);
    await expect(title(page)).toContainText("1 pair of branches collides");
  });

  test("Workshop's header says nothing when no pair collides", async ({ page }) => {
    await open(page, read(), { path: "/en/work-status/" });
    await expect(page.getByTestId("work-status-arrange")).toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => (await reads(page)).length).toBeGreaterThan(0);
    await expect(page.getByTestId("work-status-conflicts")).toHaveCount(0);
  });

  /** Each row of the spec's States, and the strings a person must see for it. */
  const STATES: readonly { name: string; answer: Answer; words: (copy: (typeof COPY)[Locale]) => string[]; action?: "again" | "copy" }[] = [
    { name: "one-worktree", answer: { state: "oneWorktree" }, words: (copy) => [copy.one.title, copy.one.body] },
    {
      name: "none",
      answer: read(),
      words: (copy) => [
        copy.none.title,
        copy === COPY.en ? "3 branches were compared with each other and with main." : "브랜치 3개를 서로, 그리고 main 브랜치와 비교했어요.",
        copy.compared.title,
        fill(copy.compared.clean, { base: "main" }),
      ],
      action: "again",
    },
    {
      name: "clean",
      answer: read({ clean: [{ id: "c", a: "feat/cart-merge", b: "docs/returns", files: ["docs/returns.md"] }] }),
      words: (copy) => [copy.none.title, copy === COPY.en ? "1 more pair changes the same files without a conflict" : "충돌하지 않는 브랜치 1쌍"],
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
          { id: "u", a: "feat/cart-merge", b: "docs/returns", files: ["README.md"], reason: "uncommitted", branch: "docs/returns" },
          { id: "l", a: "chore/old-icons", b: "기능/쿠폰-날짜", files: ["README.md"], reason: "limit", branch: null },
          { id: "f", a: "chore/old-icons", b: "main", files: [], reason: "failed", branch: null },
        ],
      }),
      words: (copy) => [
        copy.lead,
        fill(copy.holder.live, { tool: "Claude Code" }),
        copy.holder.none,
        copy.side.inProgress,
        copy.file.binary,
        copy.file.otherName,
        copy.file.ownProgram,
        copy.file.hidden,
        copy.file.tooLarge,
        fill(copy.file.deleted, { branch: "기능/쿠폰-날짜", other: "feat/cart-merge" }),
        fill(copy.hunk.why, { branch: "기능/쿠폰-날짜" }),
        copy.hunk.before,
        copy.pair.quietTitle,
        fill(copy.pair.quiet, { branches: "chore/old-icons, docs/returns" }),
        fill(copy.untried.uncommitted, { branch: "docs/returns" }),
        copy === COPY.en ? "1 pair waits for a later comparison." : "1쌍은 아직 비교할 차례가 오지 않았어요.",
        copy.untried.failed,
      ],
      action: "copy",
    },
    {
      name: "waiting",
      answer: read({
        untried: Array.from({ length: 620 }, (_, index) => ({ id: `w${index}`, a: `feat/${index}`, b: "main", files: [], reason: "limit" as const, branch: null })),
      }),
      words: (copy) => [copy.none.soFar, copy === COPY.en ? "620 pairs wait for a later comparison." : "620쌍은 아직 비교할 차례가 오지 않았어요."],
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
            await expect(page.getByTestId("harness-conflicts-copy-a")).toHaveText(fill(COPY[locale].copy.action, { branch: "feat/cart-merge" }));
            await expect(page.getByTestId("harness-conflicts-copy-b")).toHaveText(fill(COPY[locale].copy.action, { branch: "기능/쿠폰-날짜" }));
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
});
