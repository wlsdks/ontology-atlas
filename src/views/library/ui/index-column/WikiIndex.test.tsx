import { isSettled, openLibraryFolder, renderLibraryModel, wikiPageText, type LibraryFolder } from "@/tests/helpers/library-through-rust";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { waitFor } from "@/tests/helpers/wait-for";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import enMessages from "../../../../../messages/en.json";
import type { LibraryUiModel } from "@/features/library";
import { libraryModel, sourceRow } from "@/tests/helpers/library-model-literal";
import { WikiIndex, type WikiIndexProps } from "./WikiIndex";

const ONE_SOURCE = 220;
const SOURCE_TEXT = "A source.\n";

/** A page a fact of which names no source, so it needs a look. */
const uncited = (title: string, compiledAt = "someday", sources = {}) => wikiPageText({ title, compiledAt, sources, facts: ["- Nobody backs this up."] });

const BAD = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`wiki/bad${i}.md`, uncited(`Bad ${i}`)]));

/** One page per source, the newest first, beside the seven that need a look. */
function pageFiles(): Record<string, string> {
  const files: Record<string, string> = { ...BAD };
  for (let i = 0; i < ONE_SOURCE; i += 1) {
    files[`sources/p${i}.md`] = SOURCE_TEXT;
    files[`wiki/p${i}.md`] = wikiPageText({
      title: `Page ${i}`, sources: { [`sources/p${i}.md`]: SOURCE_TEXT }, compiledAt: new Date(Date.now() - (i + 1) * 600_000).toISOString(),
    });
  }
  return files;
}

const PAGES = pageFiles();

let folder: LibraryFolder;
let full: LibraryUiModel;
/** Saves files into the folder the column is drawn from, and gives its model once it is read again. */
let saved: (files: Record<string, string | null>) => Promise<LibraryUiModel>;

beforeEach(async () => {
  folder = await openLibraryFolder(PAGES);
  const { result, redraw } = renderLibraryModel(folder);
  await waitFor(() => expect(isSettled(result.current)).toBe(true));
  full = result.current;
  saved = async (files) => {
    const { version } = result.current.asked!;
    await folder.save(files);
    redraw();
    await waitFor(() => expect(result.current.asked!.version > version && isSettled(result.current)).toBe(true));
    return result.current;
  };
});

function renderIndex(over: Partial<WikiIndexProps> = {}) {
  const props: WikiIndexProps = {
    model: full,
    findings: [],
    vaultScope: "test",
    selectedSlug: null,
    onOpenPage: vi.fn(),
    onOpenCheckResults: vi.fn(),
    onEmptyPress: vi.fn(),
    readingCount: null,
    ...over,
  };
  const view = (next: WikiIndexProps) => (
    <IntlProvider locale="en" messages={enMessages}>
      <WikiIndex {...next} />
    </IntlProvider>
  );
  const { rerender } = render(view(props));
  return { props, update: (next: Partial<WikiIndexProps>) => rerender(view({ ...props, ...next })) };
}

const CURRENT = "[data-index-frame][data-current]";
const rowTitles = () => [...document.querySelectorAll(`${CURRENT} [data-index-row]`)].map((row) => row.querySelector("span.text-body")?.textContent);

describe("the wiki index column", () => {
  it("shows a capped group alone under its chip, and Escape brings the whole index back", async () => {
    renderIndex();
    const showAll = await screen.findByRole("button", { name: `Show all ${ONE_SOURCE}` });
    showAll.focus();
    fireEvent.click(showAll);
    const chip = await screen.findByRole("button", { name: /Show the whole index/ });
    expect(screen.queryByRole("heading", { name: /Needs a look/ })).toBeNull();
    expect(rowTitles().slice(0, 3)).toEqual(["Page 0", "Page 1", "Page 2"]);
    await waitFor(() => expect(document.activeElement).toBe(chip));

    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("button", { name: /Show the whole index/ })).toBeNull();
    expect(screen.getByRole("heading", { name: /Needs a look/ })).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.textContent).toBe(`Show all ${ONE_SOURCE}`));
  });

  it("goes back at once when Escape follows Show all before anything settles", async () => {
    renderIndex();
    const showAll = await screen.findByRole("button", { name: `Show all ${ONE_SOURCE}` });
    showAll.focus();
    fireEvent.click(showAll);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.getByTestId("wiki-index").dataset.state).toBe("index");
    await waitFor(() => expect(document.activeElement?.textContent).toBe(`Show all ${ONE_SOURCE}`));
  });

  it("returns to the whole index when the group shown alone empties, and stays there when it refills", async () => {
    const { update } = renderIndex();
    fireEvent.click(await screen.findByRole("button", { name: `Show all ${ONE_SOURCE}` }));
    expect(screen.getByTestId("wiki-index").dataset.state).toBe("alone");
    const sourced = Object.keys(PAGES).filter((path) => path.startsWith("wiki/p"));
    update({ model: await saved(Object.fromEntries(sourced.map((path) => [path, null]))) });
    await waitFor(() => expect(screen.getByTestId("wiki-index").dataset.state).toBe("index"));
    update({ model: await saved(PAGES) });
    await screen.findByRole("button", { name: `Show all ${ONE_SOURCE}` });
    expect(screen.getByTestId("wiki-index").dataset.state).toBe("index");
  });

  it("forgets the group shown alone when another folder opens", async () => {
    const { update } = renderIndex();
    fireEvent.click(await screen.findByRole("button", { name: `Show all ${ONE_SOURCE}` }));
    update({ vaultScope: "other" });
    await waitFor(() => expect(screen.getByTestId("wiki-index").dataset.state).toBe("index"));
    await screen.findByRole("heading", { name: /Needs a look/ });
  });

  it("draws nothing until the first check results arrive, then draws Needs a look first", async () => {
    const unread = { ...full, verdicts: new Map(), structural: { ...full.structural, unmeasured: full.wikiPages.map((page) => page.slug) } };
    const { update } = renderIndex({ model: unread, readingCount: 0 });
    await screen.findByText("Reading wiki pages · 0 so far");
    const askedColumn = () => folder.calls.some(({ args }) => (args.question as { asks?: string } | undefined)?.asks === "wiki-column");
    await waitFor(() => expect(askedColumn()).toBe(true));
    // The program answers in turn, so a later answer means the column's own has landed.
    await act(async () => { await folder.ask({ asks: "rows", base: null, measured: [] }); });
    expect(document.querySelectorAll("[data-index-row]")).toHaveLength(0);
    update({ model: full });
    const headings = await screen.findAllByRole("heading");
    expect(headings[0]!.textContent).toMatch(/^Needs a look/);
  });

  it("keeps keyboard focus on a page that newer problems push out of Needs a look's five", async () => {
    const { update } = renderIndex();
    const bad0 = (await screen.findAllByRole("button", { name: /^Bad 0 · / }))[0]!;
    bad0.focus();
    fireEvent.focus(bad0);
    const newer = Object.fromEntries(Array.from({ length: 5 }, (_, i) => [
      `wiki/worse${i}.md`, uncited(`Worse ${i}`, new Date(Date.now() - 1000).toISOString(), { "sources/p0.md": SOURCE_TEXT }),
    ]));
    update({ model: await saved(newer) });
    await screen.findAllByRole("button", { name: /^Worse 0 · / });
    await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toMatch(/^Bad 0 · /));
  });

  it("sends the cut Needs a look group to Check results and a row to the reader", async () => {
    const { props } = renderIndex();
    fireEvent.click(await screen.findByRole("button", { name: "All 7 in Check results" }));
    expect(props.onOpenCheckResults).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getAllByRole("button", { name: /^Bad 0 · No source backs this up/ })[0]!);
    expect(props.onOpenPage).toHaveBeenCalledWith("wiki/bad0");
  });

  it("offers Sources on the first day when sources wait", () => {
    const { props } = renderIndex({ model: libraryModel({ sources: [sourceRow("sources/a.md")] }) });
    fireEvent.click(screen.getByRole("button", { name: "Write wiki pages from Sources" }));
    expect(props.onEmptyPress).toHaveBeenCalledTimes(1);
  });
});
