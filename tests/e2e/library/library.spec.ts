
import { expect, test } from "@playwright/test";
import { createTranslator } from "use-intl";

import en from "../../../messages/en.json" with { type: "json" };

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { seedFirstRunSeen } from "../first-run-seed";
import { addSourcesBy, openWikiPlace } from "./wiki-place";

/**
 * Proves what only a rendered folder can: a non-Markdown source is a Library row and never in the
 * Docs tree, state words derive from disk, Find documents never proposes a secret.
 */

const VAULT = {
  "project.md": [
    "---",
    "kind: project",
    "slug: library-demo",
    "title: Library demo",
    "---",
    "",
    "# Library demo",
    "",
  ].join("\n"),
  "capabilities/checkout.md": [
    "---",
    "kind: capability",
    "slug: checkout",
    "title: Checkout",
    "---",
    "",
    "# Checkout",
    "",
  ].join("\n"),

  // Raw sources: any format, kept verbatim, never parsed.
  "sources/quarter-plan.pdf": "%PDF-1.7 quarter plan bytes\n",
  "sources/budget.xlsx": "PK budget bytes\n",

  // A page citing a hash that cannot match those bytes, so the row must report `stale`
  // rather than trusting the claim.
  "wiki/quarter-plan.md": [
    "---",
    "title: Quarter plan",
    "created_by: agent:claude",
    "compiled_at: 2026-09-05T10:00:00Z",
    "sources:",
    "  - sources/quarter-plan.pdf",
    "source_hash:",
    "  sources/quarter-plan.pdf: 0000000000000000000000000000000000000000000000000000000000000000",
    "status: draft",
    "summary: What the quarter plan commits the team to.",
    "---",
    "",
    "## Summary",
    "",
    "Three deliverables.",
    "",
    "## Facts",
    "",
    "- Three deliverables are named. [[src:sources/quarter-plan.pdf#p2]]",
    "",
    "## Decisions",
    "",
    "## Open questions",
    "",
    "## Not in sources",
    "",
  ].join("\n"),

  // A page missing `## Not in sources`, so the row must carry its problem code.
  "wiki/handover.md": [
    "---",
    "title: Handover notes",
    "created_by: human",
    "compiled_at: 2026-09-04T09:00:00Z",
    "sources: []",
    "source_hash: {}",
    "status: reviewed",
    "summary: Notes handed over by the previous owner.",
    "---",
    "",
    "## Summary",
    "",
    "Handover.",
    "",
    "## Facts",
    "",
    "## Decisions",
    "",
    "## Open questions",
    "",
  ].join("\n"),

  // Candidates for discovery, and three files it must never propose.
  "inbox/Requirements v3.pdf": "%PDF-1.7 requirements\n%% discovery proposes only files of at least sixty-four bytes\n",
  "inbox/.env": "SECRET=never-propose-me\n",
  "inbox/id_rsa": "PRIVATE KEY never-propose-me\n",
  "inbox/credentials.json": '{"token":"never-propose-me"}\n',
};

/**
 * Open the fixture folder **on the Library itself**.
 *
 * One press, not the two `/docs` needed. With no folder open the Library is a single
 * centred stage whose one control is the picker, so there is no read-only sample to step
 * past first — the destination has no sample state, because a library of somebody else's
 * documents is not a demo of anything.
 */
async function openLibrary(
  page: import("@playwright/test").Page,
  vault: Record<string, string> = VAULT,
  place: "first" | "sources" = "first",
) {
  await seedFirstRunSeen(page);
  await installDesktopRailRuntime(page, vault, undefined, {
    replaceFixture: true,
    writable: true,
    proposeSources: true,
  });
  await mountDesktopVault(page, "en");
  await page.goto(place === "sources" ? "/en/library/?tab=sources" : "/en/library/");
  /* The folder decides which shape arrives, so wait on the state rather than on a box only one has. */
  await page
    .locator(
      '[data-testid="library-page"][data-library-state="nothing-open"], [data-testid="library-page"][data-library-state="empty-folder"]',
    )
    .waitFor({ timeout: 25_000 });
}

test.describe("the Library destination", () => {
  test("lists raw sources with a state, and keeps them out of the document tree", async ({
    page,
  }) => {
    await openLibrary(page, VAULT, "sources");

    const sources = page.getByTestId("library-source-list");
    await expect(sources.getByRole("button")).toHaveCount(2);
    await expect(sources).toContainText("quarter-plan.pdf");
    await expect(sources).toContainText("budget.xlsx");
    // Format comes from the listing; a name already ending in it is not followed by a second copy.
    await expect(sources.getByTestId("library-source-format")).toHaveCount(0);

    // The one invariant the whole library rests on: a raw source is not a document. It is
    // measured in the map's Documents view: only ontology documents belong in this tree.
    await page.goto("/en/docs/");
    const tree = page.getByRole("navigation", { name: "Document list" });
    await expect(tree).toBeVisible({ timeout: 25_000 });
    await expect(tree).not.toContainText("quarter-plan.pdf");
    await expect(tree).not.toContainText("budget.xlsx");
    await expect(page.getByTestId("docs-sidebar-library-link")).toHaveCount(0);
  });

  test("indexes the wiki pages with why each needs a look, before any of them is opened", async ({
    page,
  }) => {
    await openLibrary(page);
    // The index opens on Sources; the wiki is one press.
    await openWikiPlace(page);

    const index = page.getByTestId("wiki-index");
    // Two pages, each named once by its own row; New page is "+" beside the filter, not a row.
    await expect(index.locator('[data-testid^="library-wiki-wiki/"]')).toHaveCount(2);
    await expect(page.getByTestId("library-new-page")).toBeVisible();
    await expect(index.getByTestId("library-new-page")).toHaveCount(0);

    /*
     * Both pages need a person, and the first group says why: `quarter-plan.md` records a hash these
     * bytes cannot match, and `handover.md` misses a section.
     */
    const attention = index.locator('[data-index-group="attention"]');
    await expect(attention).toHaveCount(2);
    await expect(attention.filter({ hasText: "Quarter plan" })).toContainText(/source changed/);
    await expect(attention.filter({ hasText: "Handover notes" })).toContainText("Sections are missing or misordered");

    // Every row is one height whatever its copy.
    const heights = await index.locator("[data-index-row]").evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().height)));
    expect(new Set(heights)).toEqual(new Set([44]));

    // A row cuts its lines, so the whole title and the reason are in its accessible name.
    await expect(page.getByTestId("library-wiki-wiki/handover")).toHaveAttribute("aria-label", /Handover notes/);
    await expect(page.getByTestId("library-wiki-wiki/handover")).toHaveAttribute("aria-label", /Sections are missing/);
    await expect(page.getByTestId("library-index")).not.toContainText("off-template");

    // A typed filter replaces the groups with the matching pages, drawn with the same rows.
    await page.getByTestId("library-search").fill("handover");
    await expect(index).toHaveAttribute("data-state", "matches");
    await expect(index.locator('[data-index-frame][data-current] [data-index-row]')).toHaveCount(1);
  });

  test("a source Atlas cannot read opens with that said, its pages and the way to the file", async ({ page }) => {
    await openLibrary(page, VAULT, "sources");
    await page.getByTestId("library-source-sources/quarter-plan.pdf").click();

    const reader = page.getByTestId("library-source-reader");
    await expect(reader).toContainText("quarter-plan.pdf");
    await expect(reader.getByTestId("library-source-facts")).toContainText("sources/quarter-plan.pdf");
    // A 64-zero `source_hash` parses as a number, so the page recorded no hash to compare the file with.
    const writeUp = page.getByTestId("library-source-writeup-wiki/quarter-plan");
    await expect(writeUp).toContainText("Quarter plan");
    await expect(writeUp).toContainText("Can't tell whether the source changed");
    await expect(reader.getByTestId("library-source-open")).toBeVisible();
  });

  test("ticking a candidate and confirming copies it into sources/ under its folder", async ({ page }) => {
    await openLibrary(page, { ...VAULT,
      'inbox/Schedule.pdf': '%PDF-1.7 schedule\n%% discovery proposes only files of at least sixty-four bytes\n',
      'other/Notes.pdf': '%PDF-1.7 notes\n%% discovery proposes only files of at least sixty-four bytes\n',
    }, "sources");
    await addSourcesBy(page, "library-find-documents");
    const dialog = page.getByRole('dialog');
    const query = dialog.getByRole('searchbox');
    await query.fill(' REQUIREMENTS ');
    await page.getByTestId("find-documents-candidate-inbox/Requirements v3.pdf").check();
    await query.fill('inbox/schedule');
    await expect(dialog.getByRole('checkbox')).toHaveCount(1);
    await page.getByTestId('find-documents-candidate-inbox/Schedule.pdf').check();
    await query.fill('not-present');
    await expect(dialog.getByRole('checkbox')).toHaveCount(0);
    await dialog.getByTestId('find-documents-clear-search').click();
    await expect(query).toBeFocused();
    await expect(page.getByTestId('find-documents-candidate-inbox/Requirements v3.pdf')).toBeChecked();
    await expect(page.getByTestId('find-documents-candidate-inbox/Schedule.pdf')).toBeChecked();
    await query.fill('schedule');
    await page.getByTestId("find-documents-add").click();

    // The copy keeps its folder. The row appears because the walk found a
    // new file, not because anything recorded that an import happened.
    await expect(
      page.getByTestId("library-source-sources/inbox/Requirements v3.pdf"),
    ).toBeVisible({ timeout: 25_000 });
    await expect(page.getByTestId("library-source-sources/inbox/Schedule.pdf")).toBeVisible();
    await expect(page.getByTestId("library-source-list")).toContainText("no wiki page");
    await addSourcesBy(page, "library-find-documents");
    await expect(dialog.getByRole('searchbox')).toHaveValue('');
    await expect(page.getByTestId('find-documents-candidate-other/Notes.pdf')).toBeVisible();
    await expect(page.getByTestId('find-documents-add')).toBeDisabled();
  });

  for (const empty of [true, false]) {
    test(`document discovery returns focus to its ${empty ? 'empty-stage' : 'index'} opener after an unfocused pointer click`, async ({ page }) => {
      await openLibrary(page, empty ? {
        'project.md': VAULT['project.md'],
        'inbox/Requirements.pdf': '%PDF-1.7 requirements\n%% discovery proposes only files of at least sixty-four bytes\n',
      } : VAULT, "sources");
      // The menu is gone once a way is pressed, so its row is the opener.
      const opener = page.getByTestId(empty ? 'library-guide-open' : 'library-add-sources');
      // Both open the ways first, and one of them opens the dialog.
      const choose = () => page.getByTestId(empty ? 'library-start-find-documents' : 'library-find-documents').click();
      await opener.evaluate((button) => {
        (document.activeElement as HTMLElement)?.blur();
        button.addEventListener('mousedown', (event) => event.preventDefault(), { once: true });
      });
      await opener.click();
      await choose();
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByRole('searchbox')).toBeVisible();
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(opener).toBeFocused();
      await page.keyboard.press('Enter');
      await choose();
      await expect(dialog.getByRole('searchbox')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(opener).toBeFocused();
      await page.keyboard.press('Enter');
      await choose();
      await expect(dialog.getByRole('searchbox')).toBeVisible();
      await dialog.getByTestId('find-documents-close').click();
      await expect(opener).toBeFocused();
    });
  }
});


/**
 * Measurable contracts for the narrow index: one empty state, equal step anatomy, graph labels and hit
 * ownership, full graph height, stable focus, and independent index scrolling.
 */
const NARROW_VAULT: Record<string, string> = {
  "project.md": ["---", "kind: project", "slug: narrow-demo", "title: Narrow demo", "---", "", "# Narrow demo", ""].join("\n"),
  ...Object.fromEntries(
    Array.from({ length: 12 }, (_, index) => [
      `sources/report-${String(index + 1).padStart(2, "0")}.pdf`,
      `%PDF-1.7 report ${index + 1}\n`,
    ]),
  ),
  ...Object.fromEntries(
    Array.from({ length: 8 }, (_, index) => [
      `wiki/note-${String(index + 1).padStart(2, "0")}.md`,
      [
        "---",
        `title: Note ${index + 1}`,
        "created_by: human",
        "compiled_at: 2026-09-05T10:00:00Z",
        "sources: []",
        "source_hash: {}",
        "status: draft",
        `summary: Note ${index + 1}.`,
        "---",
        "",
        "## Summary",
        "",
        `Note ${index + 1}.`,
        "",
        "## Facts",
        "",
        "## Decisions",
        "",
        "## Open questions",
        "",
        "## Not in sources",
        "",
      ].join("\n"),
    ]),
  ),
};

const NO_SOURCE_VAULT: Record<string, string> = {
  "project.md": ["---", "kind: project", "slug: empty-demo", "title: Empty demo", "---", "", "# Empty demo", ""].join("\n"),
};

test.describe("the Library pane", () => {
  test("an empty folder is one centred stage, not a workbench with a popup over it", async ({
    page,
  }) => {
    await openLibrary(page, NO_SOURCE_VAULT);

    await expect(page.getByTestId("library-page")).toHaveAttribute(
      "data-library-state",
      "empty-folder",
    );
    const stage = page.getByTestId("library-start-stage");
    await expect(stage).toBeVisible();

    /* None of the other surfaces that state emptiness is drawn, and the guide is not raised. */
    for (const gone of [
      "library-index",
      "sources-overview",
      "library-reader-landing",
    ]) {
      await expect(page.getByTestId(gone), `${gone} still draws over an empty folder`).toHaveCount(
        0,
      );
    }

    await expect(stage.getByTestId("library-start-add-files")).toBeVisible();
    await expect(stage.getByTestId("library-start-import")).toBeVisible();
    await expect(page.getByTestId("library-found-documents")).toHaveCount(0);

    // The drawing leads, whole and centred, and the act stands under it, both in view.
    const box = (await stage.boundingBox())!;
    const pane = (await stage.locator("xpath=..").boundingBox())!;
    expect(Math.abs(box.x + box.width / 2 - (pane.x + pane.width / 2))).toBeLessThan(2);
    const drawing = (await stage.getByTestId("library-constellation").boundingBox())!;
    const add = (await stage.getByTestId("library-start-add-files").boundingBox())!;
    expect(drawing.y).toBeGreaterThanOrEqual(pane.y);
    expect(drawing.y + drawing.height).toBeLessThan(add.y);
    expect(add.y + add.height).toBeLessThan(pane.y + pane.height);

    // Where the files live, what leaves and the other ways in are one press away.
    await page.getByTestId("library-guide-open").click();
    const usage = page.getByTestId("library-guide-popover");
    await expect(usage).toContainText("the sources folder inside");
    await expect(usage).toContainText("Atlas sends your sources nowhere");
    await expect(usage.getByTestId("library-start-reveal")).toBeVisible();
    await expect(usage.getByTestId("library-start-find-documents")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(usage).toHaveCount(0);

    // Exactly one title. A tie between two headings is what the hierarchy gate reads as
    // two, and this stage's own name is on the rail.
    expect(await stage.locator("h1, h2, h3").count()).toBe(1);
  });

  test("an empty Library leads with the documents the folder already holds", async ({ page }) => {
    await openLibrary(page, {
      ...NO_SOURCE_VAULT,
      "inbox/Requirements.pdf": "%PDF-1.7 requirements\n%% discovery proposes only files of at least sixty-four bytes\n",
      "inbox/Schedule.pdf": "%PDF-1.7 schedule\n%% discovery proposes only files of at least sixty-four bytes\n",
    });
    const stage = page.getByTestId("library-start-stage");
    await expect(stage.getByTestId("library-found-documents").getByRole("listitem")).toHaveCount(2);
    const library = createTranslator({ locale: "en", messages: en, namespace: "library" });
    await expect(stage.getByRole("heading", { name: library("found.pick.ask", { count: 2 }) })).toBeVisible();
    // The drawing is for a folder that holds nothing: its code is not even loaded here.
    await expect(page.getByTestId("library-constellation")).toHaveCount(0);

    await stage.locator('[data-row$="Schedule.pdf"]').press("Space");
    await expect(stage.getByRole("heading", { name: library("found.pick.ask", { count: 1 }) })).toBeVisible();
    await expect(stage.getByTestId("library-found-facts")).toContainText("Requirements.pdf");
    await stage.getByTestId("library-found-copy-all").click();
    await expect(page.getByTestId("library-page")).not.toHaveAttribute("data-library-state", "empty-folder", { timeout: 20_000 });
    await expect(page.getByTestId("library-source-list")).toContainText("Requirements.pdf");
    await expect(page.getByTestId("library-source-list")).not.toContainText("Schedule.pdf");
  });

  test("an empty Library leads with what the folder's documents say they do not know, and keeps the place", async ({ page }) => {
    const domain = (name: string) => `---\nkind: domain\ntitle: ${name}\n---\n# ${name}\n\n## Uncertainty\n\nNobody has agreed on ${name}.\n`;
    const concept = (of: string, index: number) => `---\nkind: capability\ntitle: ${of} ${index}\ndomain: domains/${of}\n---\n# ${of} ${index}\n\n${"What it covers.\n\n".repeat(40)}## Uncertainty\n\nHow long ${of} ${index} takes is not known.\n\n- [ ] Run it.\n`;
    const files: Record<string, string> = { "project.md": VAULT["project.md"]!, "domains/billing.md": domain("billing"), "domains/stock.md": domain("stock") };
    for (let index = 0; index < 70; index += 1) files[`capabilities/billing-${index}.md`] = concept("billing", index);
    for (let index = 0; index < 20; index += 1) files[`capabilities/stock-${index}.md`] = concept("stock", index);
    await openLibrary(page, files, "sources");
    const library = createTranslator({ locale: "en", messages: en, namespace: "library" });
    const domains = page.getByTestId("library-open-domains").getByRole("button");
    await expect(domains).toHaveText(["billing71", "stock21"]);
    await expect(page.getByTestId("library-constellation")).toHaveCount(0);
    const lines = page.getByTestId("library-open-lines").getByRole("listitem");
    await expect(lines.first()).toContainText("Nobody has agreed on billing.");
    expect(await lines.count()).toBeLessThan(92);

    // Read down past the next domain's name: more lines come, and the list follows.
    const text = page.getByTestId("library-start-text");
    await expect(async () => {
      await text.evaluate((node) => { node.scrollTop = node.scrollHeight; });
      await expect(lines).toHaveCount(92, { timeout: 500 });
    }).toPass();
    await text.evaluate((node) => { node.scrollTop = node.scrollHeight; });
    await expect(page.getByTestId("library-open-reading")).toHaveText("stock");
    await expect(domains.nth(1)).toHaveAttribute("aria-current", "true");

    await domains.nth(1).click();
    await expect(page.getByRole("heading", { name: library("openLines.heading", { domain: "stock" }) })).toBeVisible();
    await expect(lines).toHaveCount(21);
    expect(await text.evaluate((node) => node.scrollTop)).toBe(0);

    // A line opens its document where the words stand, and the way back leads here.
    await lines.nth(9).getByRole("link").click();
    await expect(page.getByRole("heading", { name: "Uncertainty" })).toBeInViewport();
    await page.getByTestId("map-documents-back").click();
    await expect(page.getByTestId("library-open-reading")).toHaveText("stock");
    await expect(lines.nth(9)).toBeInViewport();
  });

  /**
   * A folder with wiki pages opens on the Wiki. The Sources place's home is its overview: it fills the
   * pane under the band with no canvas, and the three steps are one press away from the page header.
   */
  test("a folder with wiki pages opens on the Wiki, and Sources opens on its overview with the guide one press away", async ({ page }) => {
    await openLibrary(page);
    await expect(page.getByTestId("wiki-index")).toBeVisible();
    await expect(page.getByTestId("library-source-list")).toHaveCount(0);
    await page.getByTestId("library-open-sources").click();
    const overview = page.getByTestId("sources-overview");
    await expect(overview).toBeVisible();
    await expect(page.getByTestId("library-reader-landing").locator("canvas")).toHaveCount(0);
    // Not raised over the overview: the guide opens only from its door.
    await expect(page.getByTestId("library-guide-popover")).toHaveCount(0);
    await expect(page.getByTestId("library-stage")).toHaveCount(0);

    // The overview is the pane: most of the reader's height, and nothing covers its first row.
    const reader = (await page.getByTestId("library-reader").boundingBox())!;
    expect((await overview.boundingBox())!.height).toBeGreaterThan(reader.height * 0.6);
    const row = overview.getByTestId("sources-recent-row").first();
    const reachable = await row.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(rect.left + 20, rect.top + rect.height / 2));
    });
    expect(reachable, "the home's first row is covered by another surface").toBe(true);

    // The next step is the progress band's door, not a header door or a second header row; with no agent
    // that can write, that is where one is connected.
    const next = page.getByTestId("library-progress-blocked-door");
    await expect(next).toBeVisible();
    const pressable = await next.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
    });
    expect(pressable, "the home's primary press is covered by another surface").toBe(true);
    await expect(page.getByTestId("library-doors")).not.toContainText("Write wiki page:");

    /*
     * The three steps, still with one shell each, now inside the popup. The heights are
     * read at a pane tall enough to draw all of it, for the reason the fold gives
     * (`library-spine.spec.ts` owns the folded geometry).
     */
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByTestId("library-guide-open").click();
    const guide = page.getByTestId("library-guide-popover");
    await expect(guide).toBeVisible();
    await expect(guide).toHaveAttribute("data-transient-surface", "anchored");
    // Anchored, not centred: it hangs under the door that opened it.
    const door = (await page.getByTestId("library-guide-open").boundingBox())!;
    const panel = (await guide.boundingBox())!;
    expect(panel.y).toBeGreaterThanOrEqual(door.y + door.height);
    expect(panel.width).toBeLessThanOrEqual(560);
    const stage = guide.getByTestId("library-stage");
    await expect(stage).toBeVisible();
    const cores: number[] = [];
    for (const step of ["gather", "compile", "read"]) {
      const row = stage.getByTestId(`library-stage-${step}`);
      await expect(row).toBeVisible();
      cores.push((await row.getByTestId("library-step-core").boundingBox())!.height);
    }
    for (const height of cores) expect(Math.abs(height - cores[0]!)).toBeLessThanOrEqual(2);
    expect(await stage.locator("dl").count()).toBe(0);

    /*
     * At most one strong press, on the lead step: the other steps' presses stay muted. Here no agent
     * can write, so the lead press is dead and muted too (the unit test reads the live case).
     */
    const ink = (testId: string) =>
      stage.getByTestId(testId).evaluate((element) => {
        const probe = (value: string) => {
          const span = document.createElement("span");
          span.style.color = value;
          document.body.append(span);
          const color = getComputedStyle(span).color;
          span.remove();
          return color;
        };
        const color = getComputedStyle(element).color;
        return color === probe("var(--color-text-primary)") ? "primary" : color === probe("var(--color-text-quaternary)") ? "quaternary" : color;
      });
    await expect(stage.getByTestId("library-stage-compile")).toHaveAttribute("data-step-state", "next");
    await expect(stage.getByTestId("library-stage-compile-button")).toBeDisabled();
    expect(await ink("library-stage-add-files")).toBe("quaternary");
    expect(await ink("library-stage-start-with")).toBe("quaternary");

    // Escape closes it and the door takes focus back — the anchored contract.
    await page.keyboard.press("Escape");
    await expect(guide).toHaveCount(0);
    await expect(page.getByTestId("library-guide-open")).toBeFocused();
    await expect(overview).toBeVisible();
  });

  test("a Wiki page returns to its question desk while Sources retains the overview", async ({ page }) => {
    await openLibrary(page, VAULT, "sources");
    await expect(page.getByTestId("sources-overview")).toBeVisible();
    await openWikiPlace(page);
    await page.getByTestId("library-wiki-wiki/quarter-plan").click();
    await expect(page.getByTestId("library-wiki-header")).toBeVisible();
    await expect(page.getByTestId("library-reader-landing")).toHaveCount(0);
    // The page's own state stands under its title, and no row of its own above it.
    await expect(page.getByTestId("library-wiki-status")).toBeVisible();
    await expect(page.getByTestId("sources-overview")).toHaveCount(0);
    await page.getByTestId("library-index-home").click();
    await expect(page.getByTestId("library-question-desk")).toBeVisible();
    await expect(page.getByTestId("sources-overview")).toHaveCount(0);
    await page.getByTestId("library-open-sources").click();
    await expect(page.getByTestId("library-reader-landing")).toBeVisible();
    await expect(page.getByTestId("sources-overview")).toBeVisible();
  });

  /**
   * The active tab draws one list; the inactive list is not in the document, so the column's height and
   * tab order belong to the list on screen. The narrow fixture has enough rows to overflow 280px.
   */
  test("the active tab draws one list, and no row is cut", async ({ page }) => {
    /*
     * A short window on purpose. Drawing **one** list is exactly what stops this column
     * overflowing at Playwright's default height, and a scroller with nothing to scroll
     * cannot fail the claims below — measured: 12 rows plus the head fit 720px with room
     * to spare once the other list left. 560px is what a 13-inch laptop leaves after the
     * browser's own chrome, so it is not an invented number either.
     */
    await page.setViewportSize({ width: 1280, height: 560 });
    await openLibrary(page, NARROW_VAULT, "sources");

    const aside = page.getByTestId("library-index");
    // 280px at `lg` is unchanged; this rewrite is about the column's insides.
    expect(Math.round((await aside.boundingBox())!.width)).toBe(280);

    /*
     * 1 — one list, and the other one is nowhere. `hidden` would not do: a hidden list
     * keeps its rows in the tab order and its doors reachable from a keyboard while
     * nothing on screen names them, which is the state the switch exists to prevent.
     */
    const sources = page.getByTestId("library-source-list");
    const wiki = page.getByTestId("wiki-index");
    await expect(sources).toBeVisible();
    await expect(wiki).toHaveCount(0);
    await expect(page.getByTestId("library-add-sources")).toBeVisible();

    // Sources is a place inside the Wiki: the header keeps the Wiki's page count, and one row leads back.
    await expect(page.getByTestId("library-wiki-count")).toHaveText("8 pages");
    await expect(page.getByTestId("library-sources-back")).toBeVisible();

    // 2 — exactly one box inside the index scrolls, and it is the column itself.
    const scrollers = await aside.evaluate((element) =>
      [...element.querySelectorAll("*")]
        .filter((node) => {
          const style = getComputedStyle(node);
          return /auto|scroll/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 1;
        })
        .map((node) => node.getAttribute("data-testid") ?? node.tagName.toLowerCase()),
    );
    expect(scrollers, "the index still has nested scrollers").toEqual(["library-index-scroll"]);
    const scroller = page.getByTestId("library-index-scroll");

    /*
     * 3 — Every row is a whole row: 32px, none crossing the column's side edges, each scrollable fully
     * into the box. A row straddling the bottom fold is not a defect; it varies with font metrics.
     */
    const measureRows = async () => {
      const rows = await aside.evaluate((element) => {
        const box = element.getBoundingClientRect();
        return [...element.querySelectorAll('[data-control="row"]')].map((node) => {
          const rect = node.getBoundingClientRect();
          return {
            height: Math.round(rect.height),
            past: rect.left < box.left - 1 || rect.right > box.right + 1,
          };
        });
      });
      expect(new Set(rows.map((row) => row.height))).toEqual(new Set([32]));
      expect(rows.filter((row) => row.past).length, "a row crosses the column's side edge").toBe(0);

      const unreachable = await scroller.evaluate((element) => {
        const names: string[] = [];
        for (const row of element.querySelectorAll('[data-control="row"]')) {
          row.scrollIntoView({ block: "nearest" });
          const box = element.getBoundingClientRect();
          const rect = row.getBoundingClientRect();
          if (rect.top < box.top - 1 || rect.bottom > box.bottom + 1) {
            names.push(row.getAttribute("data-testid") ?? "(unnamed row)");
          }
        }
        element.scrollTop = 0;
        return names;
      });
      expect(unreachable, "a row cannot be scrolled fully into the column").toEqual([]);
    };
    await measureRows();

    // 4 — the other place: its pages are 44px rows inside the index's own scroller, its views 32px.
    await openWikiPlace(page);
    await expect(wiki).toBeVisible();
    await expect(sources).toHaveCount(0);
    // The row travels with the list: Add sources is not on this half.
    await expect(page.getByTestId("library-add-sources")).toHaveCount(0);
    await expect(wiki.locator("[data-index-row]").first()).toBeVisible();
    const wikiRows = await aside.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const shape = (selector: string) =>
        [...element.querySelectorAll(selector)].map((node) => {
          const rect = node.getBoundingClientRect();
          return { height: Math.round(rect.height), past: rect.left < box.left - 1 || rect.right > box.right + 1 };
        });
      return { pages: shape("[data-index-row]"), views: shape("[data-index-view]") };
    });
    expect(new Set(wikiRows.pages.map((row) => row.height))).toEqual(new Set([44]));
    expect(new Set(wikiRows.views.map((row) => row.height))).toEqual(new Set([32]));
    expect([...wikiRows.pages, ...wikiRows.views].filter((row) => row.past).length, "a row crosses the column's side edge").toBe(0);

    // 5 — the column never hands its overflow to the page, on either half.
    expect(
      await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight + 1),
    ).toBe(false);
  });

  /** The header ends with its labelled doors, an open page is left from the list or by Escape, and the place is remembered. */
  test("the header holds only its doors, a page is left by its home row or Escape, and the place is remembered", async ({
    page,
  }) => {
    // A fold remembered by an older version has no say: the column is never folded by a person.
    await page.addInitScript(() => window.localStorage.setItem("atlas.library.index-collapsed", "on"));
    await openLibrary(page, NARROW_VAULT);
    await expect(page.getByTestId("library-index")).toBeVisible();
    await expect(page.getByTestId("library-index")).not.toHaveAttribute("data-index-folded", /.*/);

    /* 1 — The doors stand in the title bar, named and on one centre line, and no bar follows it. */
    await expect(page.locator("[data-page-title]")).toBeVisible();
    const headGeometry = await page.evaluate(() => {
      const bar = document.querySelector("[data-page-title]")!.closest("[data-page-header-bar]")!;
      const barBox = bar.getBoundingClientRect();
      const doors = [...document.querySelectorAll('[data-testid="library-doors"] button')].filter((button) => button.getBoundingClientRect().width > 0);
      return {
        inBar: doors.length > 0 && doors.every((door) => bar.contains(door)),
        unlabelled: doors.filter((door) => !(door.textContent ?? "").trim()).length,
        offCentre: Math.max(...doors.map((door) => {
          const box = door.getBoundingClientRect();
          return Math.abs(box.y + box.height / 2 - (barBox.y + bar.clientHeight / 2));
        })),
        rowsUnder: document.querySelectorAll("[data-page-header-below-space]").length,
      };
    });
    expect(headGeometry.inBar, "the doors are in the title bar").toBe(true);
    expect(headGeometry.unlabelled, "every door names itself").toBe(0);
    expect(headGeometry.offCentre, "the doors are centred on the bar").toBeLessThanOrEqual(1);
    expect(headGeometry.rowsUnder, "no second bar stands under the title").toBe(0);
    await page.getByTestId("library-guide-open").click();
    await expect(page.getByTestId("library-guide-popover").getByRole("heading", { level: 2 })).toHaveText("How to use");

    /* 2 — A page is left by the list's own home row, which then holds focus and the selection. */
    await page.keyboard.press("Escape");
    await openWikiPlace(page);
    const home = page.getByTestId("library-index-home");
    await expect(home).toHaveText("Find evidence");
    await expect(home).toHaveAttribute("aria-current", "page");
    await page.getByTestId("library-wiki-wiki/note-01").click();
    await expect(page.getByTestId("library-page")).toHaveAttribute("data-library-state", "wiki");
    await expect(home).not.toHaveAttribute("aria-current", /.*/);
    await home.click();
    await expect(page.getByTestId("library-question-desk")).toBeVisible();
    await expect(home).toBeFocused();
    await expect(home).toHaveAttribute("aria-current", "page");

    /* 3 — Escape does the same. */
    await page.getByTestId("library-wiki-wiki/note-03").click();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("library-page")).toHaveAttribute("data-library-state", "nothing-open");
    await expect(home).toBeFocused();

    /* 4 — The Sources place's home row is its overview. */
    await page.getByTestId("library-open-sources").click();
    await expect(home).toHaveText("Overview");
    await page.getByTestId("library-source-sources/report-01.pdf").click();
    await expect(page.getByTestId("library-page")).toHaveAttribute("data-library-state", "source");
    await home.click();
    await expect(page.getByTestId("library-reader-landing")).toBeVisible();

    /*
     * 5 — the place is remembered per machine, and opening a file from the home moves
     * it to that file's own list. Both are what stop the index naming one thing while the
     * reader shows another.
     */
    await openWikiPlace(page);
    /*
     * The stored answer, not a reload: reopening this fixture means driving the picker
     * again, which is a different journey and would measure the folder-restore path
     * instead of the preference. The key is what survives the machine either way.
     */
    expect(
      await page.evaluate(() => window.localStorage.getItem("atlas.library.index-segment")),
    ).toBe("wiki");
    await page.getByTestId("library-wiki-wiki/note-01").click();
    await page.getByTestId("library-index-home").click();
    await expect(page.getByTestId("library-wiki")).toBeVisible();
  });
  test("keyboard selection gives the reader focus and discovery keeps its own focus", async ({ page }) => {
    await openLibrary(page);
    await openWikiPlace(page);
    await page.getByTestId("library-wiki-wiki/quarter-plan").focus();
    await page.keyboard.press("Enter");
    // The page is ordinary Markdown, named by its header with the source it was built from.
    await expect(page.getByRole("main")).toContainText("Three deliverables");
    await expect(page.getByTestId("library-wiki-header")).toContainText("Quarter plan");
    await expect(page.getByTestId("library-wiki-source-sources/quarter-plan.pdf")).toBeVisible();
    await expect(page.getByTestId("library-reader-landing")).toHaveCount(0);
    await expect(page.getByTestId("library-reader")).toBeFocused();
    await page.getByTestId("library-index-home").click();
    await page.getByTestId("library-open-sources").click();
    await addSourcesBy(page, "library-find-documents");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect.poll(() => dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
    await expect(page.getByTestId("library-guide-open")).not.toBeFocused();
  });
});
