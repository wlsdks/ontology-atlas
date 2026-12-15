import { expect, test, type Page, type TestInfo } from "@playwright/test";
import en from "../../../messages/en.json" with { type: "json" };
import ko from "../../../messages/ko.json" with { type: "json" };
import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";

/**
 * Every name search draws only the last answer Rust gave (`use-held-answer.ts`): while the next
 * is out the rows stay, the wait is named at 400 ms, Enter is remembered, a failure is held with
 * "Search again". The answering side below stands in for Rust over the faked app runtime.
 *
 * Waits on the harness's Rust answers (`holdDesktopReads(page, NAME_SEARCHES)`,
 * `refuseDesktopSearches(page, code)`): until then `answerNameSearches` answers by plain substring,
 * so the Hangul cases at the end are `fixme`. Swapping the answering side changes only the three
 * functions below and removes that mark.
 */

type Locale = "en" | "ko";
const COPY = { en, ko } as const;

interface NameSearchControl {
  hold(): void;
  release(): void;
  refuse(code: string | null): void;
  calls(command: string): number;
}

/**
 * The answering side: decodes each snapshot the app sends and answers the four name-search
 * commands by substring of a node's or document's names, holding or refusing them on request.
 */
async function answerNameSearches(page: Page): Promise<void> {
  await page.addInitScript(() => {
    type Snapshot = {
      kinds: number[];
      names: string[][];
      ids: string[];
      projects: number[][];
      projectIds: string[];
      documents: { slug: string; names: string[] }[];
    };
    const KINDS = ["project", "domain", "capability", "element", "document", "vault-readme", "other", "unknown"];
    const NAME_COMMANDS = new Set(["open_vault_search", "open_vault_name_filter", "open_vault_rank_projects", "open_vault_similar_title"]);
    const snapshots = new Map<number, Snapshot>();
    const revisions = new Map<number, number>();
    const calls = new Map<string, number>();
    let nextOpenId = 1;
    let holding = false;
    let held: (() => void)[] = [];
    let refusal: string | null = null;

    const fold = (value: string) => value.normalize("NFC").toLowerCase().trim();
    const decodeSnapshot = (bytes: Uint8Array): { openId: number; snapshot: Snapshot } => {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const decoder = new TextDecoder();
      let at = 1;
      const u32 = () => {
        const value = view.getUint32(at, true);
        at += 4;
        return value;
      };
      const text = () => {
        const length = u32();
        const value = decoder.decode(bytes.subarray(at, at + length));
        at += length;
        return value;
      };
      const texts = () => Array.from({ length: u32() }, text);
      const openId = u32();
      const nodeCount = u32();
      const projectCount = u32();
      const documentCount = u32();
      const kinds = Array.from(bytes.subarray(at, at + nodeCount));
      at += nodeCount;
      const projectIds = Array.from({ length: projectCount }, text);
      const ids: string[] = [];
      const names: string[][] = [];
      const projects: number[][] = [];
      for (let node = 0; node < nodeCount; node += 1) {
        ids.push(text());
        names.push(texts());
        text();
        projects.push(Array.from({ length: u32() }, u32));
      }
      const documents = Array.from({ length: documentCount }, () => {
        const slug = text();
        text();
        return { slug, names: texts() };
      });
      return { openId, snapshot: { kinds, names, ids, projects, projectIds, documents } };
    };
    const keeps = (names: readonly string[], query: string) => names.some((name) => fold(name).includes(fold(query)));
    const bitsOf = (kept: boolean[]) => {
      const bytes = new Uint8Array(16 + Math.ceil(kept.length / 8));
      kept.forEach((isKept, position) => {
        if (isKept) bytes[16 + (position >> 3)]! |= 1 << (position & 7);
      });
      return bytes;
    };

    const answerName = (command: string, args: unknown): unknown => {
      if (command === "open_vault_rank_projects") {
        const request = JSON.parse(new TextDecoder().decode(args as Uint8Array)) as {
          request: number;
          query: string;
          projects: { name: string; slug: string }[];
        };
        const rows = request.query.trim()
          ? request.projects.flatMap((card, project) =>
              keeps([card.name, card.slug], request.query)
                ? [{ project, score: 7, field: "name", source: "name", text: card.name }]
                : [],
            )
          : [];
        return { request: request.request, rows, total: rows.length };
      }
      const { request } = args as { request: { stamp: { openId: number; revision: number; request: number } } & Record<string, unknown> };
      const snapshot = snapshots.get(request.stamp.openId);
      if (!snapshot) throw Object.assign(new Error("stale-open"), { code: "stale-open" });
      if (command === "open_vault_search") {
        const query = String(request.query);
        const kinds = request.kinds as string[];
        const projectIds = request.projectIds as string[];
        const kept = snapshot.names.flatMap((names, node) => {
          if (!kinds.includes(KINDS[snapshot.kinds[node]!]!)) return [];
          if (projectIds.length > 0 && !snapshot.projects[node]!.some((project) => projectIds.includes(snapshot.projectIds[project]!))) return [];
          if (query.trim() && !keeps(names, query)) return [];
          return [{ node, text: names.find((name) => keeps([name], query)) ?? names[0] ?? "" }];
        });
        const totalByKind: Record<string, number> = {};
        for (const { node } of kept) {
          const kind = KINDS[snapshot.kinds[node]!]!;
          totalByKind[kind] = (totalByKind[kind] ?? 0) + 1;
        }
        return {
          stamp: request.stamp,
          rows: kept.slice(0, Number(request.limit)).map(({ node, text }) =>
            query.trim() ? { node, score: 6, matched: { field: "name", text } } : { node, score: 0 },
          ),
          total: kept.length,
          totalByKind,
        };
      }
      if (command === "open_vault_name_filter") {
        const query = String(request.query);
        const kept =
          request.list === "documents"
            ? snapshot.documents.map((document) => keeps([...document.names, document.slug], query))
            : snapshot.names.map((names, node) => keeps([...names, snapshot.ids[node]!], query));
        const bytes = bitsOf(kept);
        const view = new DataView(bytes.buffer);
        view.setUint32(0, request.stamp.openId, true);
        view.setUint32(4, request.stamp.revision, true);
        view.setUint32(8, request.stamp.request, true);
        view.setUint32(12, kept.length, true);
        return bytes.buffer;
      }
      const title = fold(String(request.title));
      const node = snapshot.names.findIndex(
        (names, position) => KINDS[snapshot.kinds[position]!] === request.kind && names.some((name) => fold(name) === title),
      );
      return node < 0 ? { stamp: request.stamp } : { stamp: request.stamp, found: { node, score: 1 } };
    };

    const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke(command: string, args?: unknown): Promise<unknown> } })
      .__TAURI_INTERNALS__;
    const invokeNative = internals.invoke.bind(internals);
    internals.invoke = (command, args) => {
      if (command === "open_vault_snapshot") {
        const { openId, snapshot } = decodeSnapshot(args as Uint8Array);
        const id = openId === 0 ? nextOpenId++ : openId;
        const revision = (revisions.get(id) ?? 0) + 1;
        revisions.set(id, revision);
        snapshots.set(id, snapshot);
        return new Promise((resolve) => setTimeout(() => resolve({ openId: id, revision })));
      }
      if (!NAME_COMMANDS.has(command)) return invokeNative(command, args);
      calls.set(command, (calls.get(command) ?? 0) + 1);
      return new Promise((resolve, reject) => {
        const settle = () => {
          if (refusal) reject(Object.assign(new Error(refusal), { code: refusal }));
          else {
            try {
              resolve(answerName(command, args));
            } catch (error) {
              reject(error);
            }
          }
        };
        if (holding) held.push(settle);
        else setTimeout(settle);
      });
    };
    (window as unknown as { __nameSearch: NameSearchControl }).__nameSearch = {
      hold: () => {
        holding = true;
      },
      release: () => {
        holding = false;
        const waiting = held;
        held = [];
        for (const settle of waiting) settle();
      },
      refuse: (code) => {
        refusal = code;
      },
      calls: (command) => calls.get(command) ?? 0,
    };
  });
}

/** Holds every name search until `releaseNameSearches`. */
async function holdNameSearches(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as { __nameSearch: NameSearchControl }).__nameSearch.hold());
}

async function releaseNameSearches(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as { __nameSearch: NameSearchControl }).__nameSearch.release());
}

/** Refuses every name search with `code` until called with `null`. */
async function refuseNameSearches(page: Page, code: string | null): Promise<void> {
  await page.evaluate((refused) => (window as unknown as { __nameSearch: NameSearchControl }).__nameSearch.refuse(refused), code);
}

async function nameSearchCalls(page: Page, command: string): Promise<number> {
  return page.evaluate((name) => (window as unknown as { __nameSearch: NameSearchControl }).__nameSearch.calls(name), command);
}

/** Keeps a capture of the state on screen as the first observed evidence of it. */
async function keepCapture(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  const path = testInfo.outputPath(`${name}.png`);
  await page.screenshot({ path });
  await testInfo.attach(name, { path, contentType: "image/png" });
}

/** Opens the folder on the map, with the map's own `⌘K` palette ready. */
async function openMap(page: Page, locale: Locale): Promise<void> {
  await installDesktopRailRuntime(page);
  await answerNameSearches(page);
  await page.clock.install();
  await mountDesktopVault(page, locale);
  await expect(page.getByTestId("topology-index-search")).toBeVisible({ timeout: 30_000 });
}

async function openPalette(page: Page) {
  const dialog = page.getByRole("dialog").filter({ has: page.getByRole("combobox") });
  await expect(async () => {
    if (!(await dialog.isVisible())) await page.getByTestId("topology-concept-search").click();
    await expect(dialog).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  const field = dialog.getByRole("combobox");
  await expect(page.getByTestId("global-search-list")).toHaveAttribute("aria-busy", "false");
  return { dialog, field, list: page.getByTestId("global-search-list") };
}

/**
 * Records every DOM commit inside `selector` from now until `stopWatching`: the rows listed, the
 * marks drawn and whether a no-match sentence showed, so a blink between two answers is caught.
 */
async function watchCommits(page: Page, selector: string, noMatchText: string): Promise<void> {
  await page.evaluate(
    ({ selector, noMatchText }) => {
      const target = document.querySelector(selector)!;
      const seen: { rows: number; marks: string[]; noMatch: boolean; answered: string | null }[] = [];
      const record = () =>
        seen.push({
          rows: target.querySelectorAll('[role="option"]').length,
          marks: [...target.querySelectorAll("mark")].map((mark) => mark.textContent ?? ""),
          noMatch: (target.textContent ?? "").includes(noMatchText),
          answered: target.getAttribute("data-answered-query"),
        });
      const observer = new MutationObserver(record);
      observer.observe(target, { subtree: true, childList: true, characterData: true, attributes: true });
      (window as unknown as { __stopWatching: () => typeof seen }).__stopWatching = () => {
        observer.disconnect();
        return seen;
      };
    },
    { selector, noMatchText },
  );
}

async function stopWatching(page: Page) {
  return page.evaluate(() => (window as unknown as { __stopWatching: () => { rows: number; marks: string[]; noMatch: boolean; answered: string | null }[] }).__stopWatching());
}

/** The longest part of a message written as is, which a screen showing it must contain. */
function literalPartOf(message: string): string {
  return message
    .split(/\{[^}]*\}/)
    .map((part) => part.trim())
    .sort((a, b) => b.length - a.length)[0]!;
}

/** The query `answered` is the folded text marks may show: each mark is part of it. */
function marksOutside(commit: { marks: string[]; answered: string | null }): string[] {
  const answered = (commit.answered ?? "").toLowerCase();
  return commit.marks.filter((mark) => !answered.includes(mark.toLowerCase()));
}

for (const locale of ["en", "ko"] as const) {
  test.describe(`name search answers from Rust (${locale})`, () => {
    const copy = COPY[locale].searchWidgets.globalSearch;

    test("the palette holds the last answer, names the wait at 400 ms and swaps once", async ({ page }, testInfo) => {
      await openMap(page, locale);
      const { field, list } = await openPalette(page);
      await field.fill("정산");
      await expect(list).toHaveAttribute("data-answered-query", "정산");
      const rowsBefore = await list.locator('[role="option"]').count();
      expect(rowsBefore).toBeGreaterThan(0);

      await holdNameSearches(page);
      await watchCommits(page, '[data-testid="global-search-list"]', literalPartOf(copy.emptyNoMatch));
      await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1_000));
      await field.press("End");
      await field.pressSequentially(" 원");
      await expect(list).toHaveAttribute("aria-busy", "true");
      await page.clock.runFor(399);
      await expect(page.getByTestId("global-search-pending")).toHaveCount(0);
      await keepCapture(page, testInfo, `palette-behind-${locale}`);
      await page.clock.runFor(1);
      await expect(page.getByTestId("global-search-pending")).toHaveText(copy.searching);
      await keepCapture(page, testInfo, `palette-waiting-${locale}`);

      await releaseNameSearches(page);
      await expect(list).toHaveAttribute("data-answered-query", "정산 원");
      await expect(page.getByTestId("global-search-pending")).toHaveCount(0);
      await keepCapture(page, testInfo, `palette-answered-${locale}`);
      await page.clock.resume();
      const commits = await stopWatching(page);
      expect(commits.filter((commit) => commit.rows === 0), "a commit drew no row between two answers").toEqual([]);
      expect(commits.filter((commit) => commit.noMatch), "a no-match sentence showed while behind").toEqual([]);
      expect(commits.flatMap(marksOutside), "a mark from a query that was not answered").toEqual([]);
      expect(new Set(commits.map((commit) => commit.answered)), "the rows swapped more than once").toEqual(new Set(["정산", "정산 원"]));
    });

    test("a failed search says so, keeps it until the next answer, and Search again recovers", async ({ page }, testInfo) => {
      await openMap(page, locale);
      const { field, list } = await openPalette(page);
      await refuseNameSearches(page, "search-failed");
      const before = await nameSearchCalls(page, "open_vault_search");
      await field.fill("결제");
      const failed = page.getByTestId("global-search-failed");
      await expect(failed).toContainText("search-failed");
      await expect(list.locator('[role="option"]')).toHaveCount(0);
      expect(await nameSearchCalls(page, "open_vault_search")).toBe(before + 1);
      await keepCapture(page, testInfo, `palette-failed-${locale}`);

      await refuseNameSearches(page, null);
      await page.getByTestId("global-search-again").click();
      await expect(failed).toHaveCount(0);
      await expect(list).toHaveAttribute("data-answered-query", "결제");
      await expect(list.locator('[role="option"]').first()).toContainText("결제");
      await expect(field).toBeFocused();
    });

    test("Enter pressed before the answer selects its first row on the map", async ({ page }) => {
      await openMap(page, locale);
      const { dialog, field } = await openPalette(page);
      await holdNameSearches(page);
      await field.fill("청구서");
      await field.press("Enter");
      await expect(dialog).toBeVisible();
      await releaseNameSearches(page);
      await expect(dialog).toBeHidden();
      await expect(page.getByTestId("map-detail-panel")).toHaveAttribute("data-selected-node-id", "capability:invoice");
    });

    test("INDEX shows the whole list until the answer, then folds to it", async ({ page }, testInfo) => {
      await openMap(page, locale);
      const search = page.getByTestId("topology-index-search");
      const tree = page.getByTestId("topology-index-tree");
      const rowsAtRest = await tree.locator("[data-index-row]").count();
      await holdNameSearches(page);
      await search.fill("정산");
      await expect(tree).toHaveAttribute("aria-busy", "true");
      await expect(tree.locator("[data-index-row]")).toHaveCount(rowsAtRest);
      await expect(page.getByTestId("index-filter-status")).toHaveText("");
      await releaseNameSearches(page);
      await expect(tree).toHaveAttribute("data-answered-query", "정산");
      await expect(page.getByTestId("index-filter-status")).toContainText(/\d/);

      await refuseNameSearches(page, "search-failed");
      await search.fill("주문");
      await expect(page.getByTestId("index-filter-failed")).toContainText("search-failed");
      await expect(tree).not.toHaveAttribute("data-answered-query");
      await keepCapture(page, testInfo, `index-failed-${locale}`);
      await refuseNameSearches(page, null);
      await page.getByTestId("index-filter-again").click();
      await expect(tree).toHaveAttribute("data-answered-query", "주문");
    });
  });
}

test("the palette holds and swaps the same way with reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openMap(page, "en");
  const { field, list } = await openPalette(page);
  await field.fill("정산");
  await expect(list).toHaveAttribute("data-answered-query", "정산");
  await holdNameSearches(page);
  await field.press("End");
  await field.pressSequentially(" 원");
  await expect(list).toHaveAttribute("data-answered-query", "정산");
  await expect(list.locator('[role="option"]').first()).toBeVisible();
  await releaseNameSearches(page);
  await expect(list).toHaveAttribute("data-answered-query", "정산 원");
});

test("the documents tree and the project palette hold their answer and say when they fail", async ({ page }) => {
  await openMap(page, "en");
  await page.goto("/en/docs/?guides=off");
  const toggle = page.getByTestId("docs-sidebar-search-toggle");
  await expect(toggle).toBeVisible({ timeout: 30_000 });
  await toggle.click();
  const field = page.getByPlaceholder(en.vaultWidgets.parts.sidebar.searchPlaceholder);
  const tree = page.getByTestId("docs-vault-tree");
  await field.fill("invoice");
  await expect(tree).toHaveAttribute("data-answered-query", "invoice");
  await holdNameSearches(page);
  await field.fill("checkout");
  await expect(tree).toHaveAttribute("data-answered-query", "invoice");
  await expect(tree).toHaveAttribute("aria-busy", "true");
  await releaseNameSearches(page);
  await expect(tree).toHaveAttribute("data-answered-query", "checkout");
  await refuseNameSearches(page, "search-failed");
  await field.fill("order");
  await expect(page.getByTestId("docs-tree-filter-failed")).toContainText("search-failed");
  await refuseNameSearches(page, null);
  await page.getByTestId("docs-tree-filter-again").click();
  await expect(tree).toHaveAttribute("data-answered-query", "order");

  await page.goto("/en/project/fallback/?slug=storefront&guides=off");
  await expect(page.getByTestId("project-detail-actions")).toBeVisible({ timeout: 30_000 });
  const input = page.locator("input#project-search-input");
  const shortcut = process.platform === "darwin" ? "Meta+k" : "Control+k";
  await expect(async () => {
    if (!(await input.isVisible())) await page.keyboard.press(shortcut);
    await expect(input).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await refuseNameSearches(page, "search-failed");
  // A second shortcut press can reopen the palette and clear a query typed in between.
  await expect(async () => {
    await input.fill("online");
    await expect(input).toHaveValue("online", { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await expect(page.getByTestId("project-search-failed")).toContainText("search-failed");
  await refuseNameSearches(page, null);
  await page.getByTestId("project-search-again").click();
  await expect(page.getByTestId("project-search-list")).toHaveAttribute("data-answered-query", "online");
});

test.describe("a Hangul syllable in progress and initials", () => {
  // Waits on S3: the substring answering side above has no Hangul rules; Rust's `name-match` does.
  test.fixme(true, "waits on the harness answering name searches with Rust (S3)");

  test("every surface answers a half-typed syllable and initials as Rust does", async ({ page }) => {
    await openMap(page, "ko");
    const { field, list } = await openPalette(page);
    await field.fill("ㅈㅅ");
    await expect(list.locator('[role="option"]').first()).toContainText("정산");
    await field.fill("정ㅅ");
    await expect(list.locator('[role="option"]').first()).toContainText("정산");
    await page.keyboard.press("Escape");
    const index = page.getByTestId("topology-index-search");
    await index.fill("ㅈㅅ");
    await expect(page.getByTestId("topology-index-tree")).toHaveAttribute("data-answered-query", "ㅈㅅ");
    await expect(page.getByTestId("topology-index-tree")).toContainText("정산");
  });
});
