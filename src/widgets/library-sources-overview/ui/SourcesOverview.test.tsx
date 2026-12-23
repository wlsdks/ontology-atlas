import { isSettled, openLibraryFolder, renderLibraryModel, wikiPageText } from "@/tests/helpers/library-through-rust";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { IntlProvider } from "use-intl";
import { afterEach, describe, expect, it } from "vitest";

import type { LibrarySourceRow } from "@/entities/docs-vault";
import type { LibraryUiModel } from "@/features/library";

import en from "../../../../messages/en.json";
import { SourcesOverview, type SourcePick, type SourcesNextBatch } from "../index";

/** Sources by path, and whether each has its page. */
type Pile = Readonly<Record<string, "page" | "waiting">>;

const SOURCE_TEXT = "A source.\n";
const pageOf = (path: string) => `wiki/${path.slice("sources/".length).replaceAll("/", "-")}`;

function folder(name: string, compiled: number, waiting: number): Pile {
  return Object.fromEntries(Array.from({ length: compiled + waiting }, (_, i) => [`sources/${name}/doc-${i}.md`, i < compiled ? "page" : "waiting"]));
}

/** The files of `pile`, with `null` for each file of `before` it no longer has. */
function filesOf(pile: Pile, before: Pile = {}): Record<string, string | null> {
  const files: Record<string, string | null> = {};
  for (const path of Object.keys(before)) if (!(path in pile)) files[path] = null;
  for (const [path, has] of Object.entries(pile)) {
    if (before[path] === has) continue;
    if (!(path in before)) files[path] = SOURCE_TEXT;
    if (has === "page") files[pageOf(path)] = wikiPageText({ title: path, sources: { [path]: SOURCE_TEXT }, compiledAt: "someday" });
  }
  return files;
}

interface Drawn {
  readingCount?: number | null;
  needsAgent?: boolean;
  batch?: (sources: readonly LibrarySourceRow[]) => SourcesNextBatch;
}

const nextBatch = (sources: readonly LibrarySourceRow[], running: ReadonlySet<string> = new Set()): SourcesNextBatch =>
  ({ next: sources.filter((source) => source.needsCompile).slice(0, 10), running, rest: 0 });

let renders = 0;

function Harness({ model, readingCount = null, needsAgent = false, batch = nextBatch }: Drawn & { model: LibraryUiModel }) {
  const [pick, setPick] = useState<SourcePick | null>(null);
  // Each render is a first arrival: a folder seen once draws its bars at once afterwards.
  const [scope] = useState(() => `folder-${(renders += 1)}`);
  return (
    <IntlProvider locale="en" messages={en}>
      <SourcesOverview
        scope={scope}
        asked={model.asked}
        sources={model.sources}
        pages={model.wikiPages}
        batch={batch(model.sources)}
        needsAgent={needsAgent}
        readingCount={readingCount}
        pick={pick}
        onPick={setPick}
        onOpenPage={() => undefined}
        onOpenSource={() => undefined}
      />
    </IntlProvider>
  );
}

/** Draws the home of a folder holding `pile`; `update` saves another pile, or draws it otherwise, and waits for its rows. */
async function overview(pile: Pile, drawn: Drawn = {}) {
  const open = await openLibraryFolder(filesOf(pile) as Record<string, string>);
  const { result, redraw } = renderLibraryModel(open);
  const tables = () => open.calls.filter(({ command, args }) => command === "open_vault_library" && (args.question as { asks: string }).asks === "sources-table").length;
  await waitFor(() => expect(isSettled(result.current)).toBe(true));
  const view = render(<Harness model={result.current} {...drawn} />);
  const answered = async () => {
    await waitFor(() => expect(tables()).toBeGreaterThan(0));
    await act(async () => { await open.ask({ asks: "folders-alike", key: "", table: { grouping: null, hasReadAll: true, writing: [], sort: { column: "name", descending: false }, pick: null, waitingNamed: 0 } }); });
  };
  await answered();
  return async (next: Pile, nextDrawn: Drawn = {}) => {
    const files = filesOf(next, pile);
    pile = next;
    if (Object.keys(files).length > 0) {
      const { version } = result.current.asked!;
      await open.save(files);
      redraw();
      await waitFor(() => expect(result.current.asked!.version > version && isSettled(result.current)).toBe(true));
    }
    act(() => view.rerender(<Harness model={result.current} {...nextDrawn} />));
    await answered();
  };
}

const byRowIndex = (a: Element, b: Element) => Number(a.getAttribute("aria-rowindex")) - Number(b.getAttribute("aria-rowindex"));

// In the order the table states; while rows glide their DOM order is the one before the change.
const rowNames = () => screen.getAllByTestId("sources-row").sort(byRowIndex).map((element) => within(element).getByRole("button").textContent);

const rowOf = (name: string) => screen.getAllByTestId("sources-row").find((element) => within(element).getByRole("button").textContent?.startsWith(name))!;

afterEach(cleanup);

describe("SourcesOverview", () => {
  it("names the real folder on a first day with one file directly in sources/", async () => {
    await overview({ "sources/q4-planning-notes.md": "waiting" });
    expect(rowNames()).toEqual(["sources"]);
    expect(screen.queryByText(en.library.sourcesHome.topLevel)).toBeNull();
    expect(screen.getByTestId("sources-group-folder").getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("sources-recent-steps")).toBeTruthy();
    expect(screen.getByTestId("sources-meta").textContent).toBe("1 folder · 1 source");
  });

  it("asks for a coding agent before the press while the write button waits for one", async () => {
    const { steps } = en.library.sourcesHome.recent;
    const beforeAction = (message: string) => message.split("{action}")[0]!;
    const firstStep = () => within(screen.getByTestId("sources-recent-steps")).getAllByRole("listitem")[0]!.textContent;
    const update = await overview({ "sources/fees.csv": "waiting" }, { needsAgent: true });
    expect(firstStep()).toContain(beforeAction(steps.connectThenPress));
    await update({ "sources/fees.csv": "waiting" });
    expect(firstStep()).not.toContain(beforeAction(steps.connectThenPress));
  });

  it("tells nobody to press while the agent writes, and says how many are still to be written", async () => {
    await overview(folder("queue", 0, 6), { batch: (rows) => ({ next: rows, running: new Set(rows.map((row) => row.path)), rest: 0 }) });
    expect(screen.queryByTestId("sources-recent-steps")).toBeNull();
    expect(screen.getByTestId("sources-panel").textContent).toContain("6 sources are still to be written.");
  });

  it("draws no empty panel once nothing is left to write: the band says so", async () => {
    await overview(folder("done", 3, 0));
    expect(screen.queryByTestId("sources-panel")).toBeNull();
  });

  it("says how the recent pages are ordered only once there is one to order", async () => {
    await overview({ "sources/fees.csv": "waiting" });
    expect(screen.queryByText(en.library.sourcesHome.recent.order)).toBeNull();
    cleanup();
    await overview({ "sources/fees.csv": "waiting" }, { readingCount: 1 });
    expect(screen.getByText(en.library.sourcesHome.recent.order)).toBeTruthy();
  });

  it("reads by file type when the files sit in one first-level folder beside sources/ itself", async () => {
    await overview({ "sources/loose.pdf": "waiting", "sources/only/a.md": "waiting", "sources/only/b.md": "waiting" });
    expect(screen.getByTestId("sources-group-type").getAttribute("aria-checked")).toBe("true");
  });

  it("draws the rows of the first files counted while the folder is still being read", async () => {
    const first = { ...folder("alpha", 1, 2), ...folder("beta", 0, 1) };
    await overview(first, { readingCount: 4 });
    expect(rowNames()).toEqual(["alpha", "beta"]);
    expect(screen.getByTestId("sources-reading").textContent).toContain("4");
    // Five rows of Recently written are held while pages may still arrive.
    expect(screen.getByTestId("sources-recent").querySelector("ol")!.style.minHeight).toBe("260px");
  });

  it("sorts the rows of the publish that ends the read", async () => {
    const a = folder("a", 0, 1);
    const update = await overview(a, { readingCount: 1 });
    await update({ ...a, ...folder("b", 0, 5) });
    await waitFor(() => expect(rowNames()).toEqual(["b", "a"]));
  });

  it("sorts by Waiting at first and by a pressed header after, with aria-sort on the header", async () => {
    await overview({ ...folder("few", 3, 1), ...folder("many", 0, 5), ...folder("mid", 1, 3) });
    expect(rowNames()).toEqual(["many", "mid", "few"]);
    const waiting = screen.getByTestId("sources-sort-waiting");
    expect(waiting.closest('[role="columnheader"]')!.getAttribute("aria-sort")).toBe("descending");
    fireEvent.click(screen.getByTestId("sources-sort-name"));
    expect(screen.getByTestId("sources-sort-name").closest('[role="columnheader"]')!.getAttribute("aria-sort")).toBe("ascending");
    expect(waiting.closest('[role="columnheader"]')!.getAttribute("aria-sort")).toBe("none");
    await waitFor(() => expect(rowNames()).toEqual(["few", "many", "mid"]));
  });

  it("keeps the rows in their earlier DOM order while they glide to a re-sort, so none is re-inserted", async () => {
    await overview({ ...folder("few", 3, 1), ...folder("many", 0, 5), ...folder("mid", 1, 3) });
    fireEvent.click(screen.getByTestId("sources-sort-name"));
    await waitFor(() => expect(rowNames()).toEqual(["few", "many", "mid"]));
    const domOrder = screen.getAllByTestId("sources-row");
    expect(domOrder.map((element) => within(element).getByRole("button").textContent)).toEqual(["many", "mid", "few"]);
    expect(domOrder.map((element) => element.style.translate)).toEqual(["0px 48px", "0px 96px", "0px"]);
  });

  it("holds the row order while counts change and rows are not arriving", async () => {
    const sources = { ...folder("a", 0, 2), ...folder("b", 0, 1) };
    const update = await overview(sources);
    expect(rowNames()).toEqual(["a", "b"]);
    await update({ ...sources, "sources/b/new-1.md": "waiting", "sources/b/new-2.md": "waiting" });
    await waitFor(() => expect(rowOf("b").textContent).toContain("3"));
    expect(rowNames()).toEqual(["a", "b"]);
  });

  it("keeps an alike row's key and place when a batch pulls one of its folders out", async () => {
    const sources: Pile = Object.assign({}, ...["z1", "z2", "z3", "z4", "z5", "z6"].map((name) => folder(name, 0, 3)), ...["a1", "a2", "a3", "a4", "a5"].map((name) => folder(name, 0, 2)));
    const update = await overview(sources);
    const before = screen.getAllByTestId("sources-row").map((element) => `${element.getAttribute("data-key")}#${element.getAttribute("aria-rowindex")}`);
    await update(sources, { batch: (rows) => nextBatch(rows, new Set(["sources/z1/doc-0.md"])) });
    await waitFor(() => expect(rowNames().at(-1)).toBe("z1"));
    const after = screen.getAllByTestId("sources-row").map((element) => `${element.getAttribute("data-key")}#${element.getAttribute("aria-rowindex")}`);
    expect(after.slice(0, before.length)).toEqual(before);
  });

  it("fades a row that leaves where it was, hidden from assistive technology", async () => {
    const sources = { ...folder("a", 0, 2), ...folder("b", 0, 1) };
    const update = await overview(sources);
    await update(folder("a", 0, 2));
    const leaving = await screen.findByTestId("sources-row-leaving");
    expect(leaving.getAttribute("aria-hidden")).toBe("true");
    expect(leaving.style.translate).toBe("0px 48px");
    expect(rowNames()).toEqual(["a"]);
  });

  it("picks a row on press and clears the pick on Escape", async () => {
    await overview({ ...folder("a", 0, 2), ...folder("b", 1, 1) });
    fireEvent.click(rowOf("a"));
    await waitFor(() => expect(rowOf("a").hasAttribute("data-picked")).toBe(true));
    expect(screen.getByTestId("sources-panel").textContent).toContain(en.library.sourcesHome.panel.waitingTitle);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(rowOf("a").hasAttribute("data-picked")).toBe(false);
  });

  it("keeps a picked alike row picked when one of its folders changes and leaves it", async () => {
    const alike: Pile = Object.assign({}, ...["b1", "b2", "b3", "b4", "b5", "b6"].map((name) => folder(name, 2, 1)));
    const update = await overview(alike);
    expect(screen.getAllByTestId("sources-row")).toHaveLength(1);
    fireEvent.click(screen.getAllByTestId("sources-row")[0]!);
    await waitFor(() => expect(screen.getAllByTestId("sources-row")[0]!.hasAttribute("data-picked")).toBe(true));
    await update({ ...alike, "sources/b6/new.md": "waiting" });
    await waitFor(() => expect(screen.getAllByTestId("sources-row")).toHaveLength(2));
    const shared = screen.getAllByTestId("sources-row").find((element) => element.getAttribute("data-key")!.startsWith("alike:"))!;
    expect(shared.hasAttribute("data-picked")).toBe(true);
  });

  it("says once that a picked folder left, and clears that line on the next pick", async () => {
    const sources = { ...folder("a", 0, 2), ...folder("b", 0, 1) };
    const update = await overview(sources);
    fireEvent.click(rowOf("b"));
    await waitFor(() => expect(rowOf("b").hasAttribute("data-picked")).toBe(true));
    await update(folder("a", 0, 2));
    expect(await screen.findByTestId("sources-pick-gone")).toBeTruthy();
    fireEvent.click(rowOf("a"));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("sources-pick-gone")).toBeNull();
  });

  it("lists Next to write in the batch's order and moves up by one when a file gets its page", async () => {
    const files = folder("queue", 0, 11);
    const first = Object.keys(files).sort();
    const update = await overview(files, { batch: (rows) => ({ next: rows.slice(0, 10), running: new Set(), rest: 1 }) });
    const listed = () => screen.getAllByTestId("sources-panel-file").map((element) => element.getAttribute("title"));
    expect(listed()).toEqual(first.slice(0, 10));
    await update({ ...files, [first[0]!]: "page" }, { batch: (rows) => ({ next: rows.slice(1, 11), running: new Set(), rest: 0 }) });
    expect(listed()).toEqual(first.slice(1, 11));
  });

  it("tints the file being written and passes a reading scan down its sheet, saying so to a screen reader", async () => {
    await overview(folder("queue", 0, 3), { batch: (rows) => ({ next: rows, running: new Set([rows[0]!.path]), rest: 0 }) });
    const [reading, waiting] = screen.getAllByTestId("sources-panel-file");
    expect(reading!.getAttribute("data-writing")).toBe("true");
    expect(reading!.querySelector(".motion-sheet-scan")).not.toBeNull();
    expect(reading!.textContent).toContain(en.library.sourcesHome.writing);
    expect(waiting!.querySelector(".motion-sheet-scan")).toBeNull();
  });

  it("shares one row among five alike folders", async () => {
    const alike: Pile = Object.assign({}, ...["b1", "b2", "b3", "b4", "b5"].map((name) => folder(name, 2, 1)));
    await overview({ ...alike, ...folder("other", 0, 4) });
    expect(screen.getAllByTestId("sources-row")).toHaveLength(2);
  });
});
