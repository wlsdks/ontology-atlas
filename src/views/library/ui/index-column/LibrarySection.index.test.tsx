import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { IntlProvider, useTranslations } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import enMessages from "../../../../../messages/en.json";
import { writeLibraryIndexQuery } from "@/shared/lib/preferences/library-preferences";
import { readArrivalMemory, writeArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory-store";
import type { LibraryUiModel } from "@/features/library";
import { libraryModel } from "@/tests/helpers/library-model-literal";
import { LibrarySection } from "./LibrarySection";

/** The folder's answer to the wiki column's question, which only the app's Rust gives. */
const answer = vi.hoisted(() => ({ column: null as unknown }));
vi.mock("@/features/library", async (original) => {
  const actual = await original<typeof import("@/features/library")>();
  return {
    ...actual,
    useLibraryAnswer: (...asked: Parameters<typeof actual.useLibraryAnswer>) => {
      const real = actual.useLibraryAnswer(...asked);
      return answer.column ? { ...real, held: { reply: answer.column } } : real;
    },
  };
});

const pageRow = (slug: string, title: string) => ({ slug, title, sourcePaths: [], createdBy: "agent:claude", compiledAt: null });
const MODEL = libraryModel({ wikiPages: [pageRow("wiki/a", "A"), pageRow("wiki/b", "B")] });

type ReportProp = { count: number; open: boolean; onOpen: () => void; running?: boolean; unseen?: boolean };

function Harness({ onNewPage = null, onSelect = () => {}, report = null, model = MODEL }: { onNewPage?: ((title: string) => void) | null; onSelect?: (slug: string) => void; report?: ReportProp | null; model?: LibraryUiModel }) {
  const t = useTranslations("library");
  return (
    <LibrarySection
      log={{ open: false, onOpen: () => {} }}
      model={model}
      selectedSlug={null}
      selectedSourcePath={null}
      onSelect={onSelect}
      onOpenSource={() => {}}
      vaultScope="test"
      onAddFiles={() => {}}
      onFindDocuments={() => {}}
      onImportFromService={() => {}}
      onNewPage={onNewPage}
      report={report}
      /* The views and the index are the wiki half of the column; the switch above it decides. */
      segment="wiki"
      onSegmentChange={() => {}}
      onAskInside={() => {}}
      busy={false}
      t={t}
    />
  );
}

function mount(node: React.ReactNode) {
  return render(<IntlProvider locale="en" messages={enMessages}>{node}</IntlProvider>);
}

/*
 * The index's search field now remembers what was typed for as long as the tab lives, so a
 * door to `/agents` and back does not cost a retype (slice U2). That memory is this
 * module's, so inside one test file a case that types a query would otherwise hand it to
 * the next case's mount. Emptying the field is what the product calls to forget it.
 */
beforeEach(() => {
  answer.column = null;
  writeLibraryIndexQuery("", "");
  writeArrivalMemory("test:library-new-page", "");
});

describe("a new page never takes the file of a page already here", () => {
  it("shows no file before a title, and lists the sections without their markup", () => {
    mount(<Harness onNewPage={vi.fn()} model={libraryModel({ wikiPages: [] })} />);
    fireEvent.click(screen.getByTestId("library-new-page"));
    const dialog = screen.getByTestId("library-new-page-row");
    expect(dialog).toHaveTextContent("The file is named after the title.");
    expect(dialog.textContent).not.toMatch(/\.md|##/u);
    fireEvent.change(screen.getByTestId("library-new-page-title"), { target: { value: "Refund rules" } });
    expect(dialog).toHaveTextContent("wiki/refund-rules.md");
  });

  it("keeps a half-written title through Escape and forgets it once the page is made", async () => {
    mount(<Harness onNewPage={vi.fn().mockResolvedValue(true)} model={libraryModel({ wikiPages: [] })} />);
    const openIt = () => fireEvent.click(screen.getByTestId("library-new-page"));
    openIt();
    fireEvent.change(screen.getByTestId("library-new-page-title"), { target: { value: "Refund rules" } });
    fireEvent.keyDown(screen.getByTestId("library-new-page-title"), { key: "Escape" });
    openIt();
    expect(screen.getByTestId("library-new-page-title")).toHaveValue("Refund rules");
    fireEvent.click(screen.getByTestId("library-new-page-make"));
    await waitFor(() => expect(readArrivalMemory("test:library-new-page")).toBe(""));
  });

  it("says before the press that a title names a page already here, and opens it instead of writing", () => {
    const onNewPage = vi.fn();
    const onSelect = vi.fn();
    const model = libraryModel({ wikiPages: [pageRow("wiki/C", "C"), pageRow("wiki/refund-rules", "Refunds")] });
    mount(<Harness onNewPage={onNewPage} onSelect={onSelect} model={model} />);
    const type = (value: string) => {
      fireEvent.click(screen.getByTestId("library-new-page"));
      fireEvent.change(screen.getByTestId("library-new-page-title"), { target: { value } });
    };

    // "C++" and "C" are one file, and on this disk so are `c.md` and `C.md`.
    type("C++");
    expect(screen.getByTestId("library-new-page-note")).toHaveTextContent("This file already holds “C”.");
    expect(screen.getByTestId("library-new-page-make")).toHaveTextContent("Open page");
    fireEvent.click(screen.getByTestId("library-new-page-make"));
    expect(onSelect).toHaveBeenLastCalledWith("wiki/C");

    // The same title in another file: named and one press away, and still allowed.
    type(" refunds ");
    expect(screen.getByTestId("library-new-page-make")).toHaveTextContent("Create page");
    fireEvent.click(screen.getByTestId("library-new-page-open-same-title"));
    expect(onSelect).toHaveBeenLastCalledWith("wiki/refund-rules");
    expect(onNewPage).not.toHaveBeenCalled();

    type("Refunds");
    fireEvent.click(screen.getByTestId("library-new-page-make"));
    expect(onNewPage).toHaveBeenCalledWith("Refunds");
  });
});

describe("a group shown alone", () => {
  it("gives focus back to its Show all line on Escape, even one pressed before anything settles", async () => {
    const row = (slug: string) => ({ slug, title: slug, group: "documents", reasons: [], writtenAtMs: null });
    const group = { key: "documents", count: 7, rows: ["wiki/a", "wiki/b"].map(row) };
    answer.column = { groups: [group], whole: { ...group, rows: ["wiki/a", "wiki/b", "wiki/c"].map(row) }, named: [] };
    mount(<Harness />);
    const showAll = () => screen.getByRole("button", { name: "Show all 7" });
    act(() => showAll().focus());
    fireEvent.click(showAll());
    expect(screen.getByTestId("wiki-index")).toHaveAttribute("data-state", "alone");
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.getByTestId("wiki-index")).toHaveAttribute("data-state", "index");
    await waitFor(() => expect(showAll()).toHaveFocus());
  });
});

describe("a focused page that newer ones push out of its group", () => {
  it("keeps the keyboard in the list", () => {
    const row = (slug: string) => ({ slug, title: slug, group: "documents", reasons: [], writtenAtMs: null });
    const column = (slugs: string[]) => ({ groups: [{ key: "documents", count: 7, rows: slugs.map(row) }], whole: null, named: [] });
    answer.column = column(["wiki/a", "wiki/b"]);
    const { rerender } = mount(<Harness />);
    const pushedOut = screen.getByTestId("library-wiki-wiki/b");
    act(() => pushedOut.focus());
    answer.column = column(["wiki/newer", "wiki/a"]);
    rerender(<IntlProvider locale="en" messages={enMessages}><Harness /></IntlProvider>);
    expect(pushedOut).not.toBeInTheDocument();
    expect(screen.getByTestId("wiki-index")).toContainElement(document.activeElement as HTMLElement);
  });
});
