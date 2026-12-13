import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { waitFor } from "@/tests/helpers/wait-for";
import { IntlProvider, useTranslations } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import enMessages from "../../../../../messages/en.json";
import { writeLibraryIndexQuery } from "@/shared/lib/preferences/library-preferences";
import type { LibraryUiModel } from "@/features/library";
import { LibrarySection } from "./LibrarySection";

const MODEL = {
  sources: [],
  wikiPages: [
    { slug: "wiki/a", title: "A", sourcePaths: [], createdBy: "agent:claude", compiledAt: null },
    { slug: "wiki/b", title: "B", sourcePaths: [], createdBy: "agent:claude", compiledAt: null },
  ],
  needsCompileCount: 0,
  notCompiledCount: 0,
  staleCount: 0,
  pathsNeedingHash: [],
  verdicts: new Map(),
  offTemplateCount: 0,
  hashes: new Map(),
  pageFacts: new Map(),
  log: { lastCompile: null, lastLint: null },
  /* The index reads source doubt from the pairing and waits for the app checks in `structural`. */
  pairing: { originalsByWiki: new Map(), writeUpsBySource: new Map() },
  structural: { unmeasured: [], findingCount: 0 },
} as unknown as LibraryUiModel;

type ReportProp = { count: number; open: boolean; onOpen: () => void; running?: boolean; unseen?: boolean };

function Harness({ onNewPage = null, onSelect = () => {}, report = null, model = MODEL }: { onNewPage?: ((title: string) => void) | null; onSelect?: (slug: string) => void; report?: ReportProp | null; model?: LibraryUiModel }) {
  const t = useTranslations("library");
  return (
    <LibrarySection
      model={model}
      selectedSlug={null}
      selectedSourcePath={null}
      onSelect={onSelect}
      onOpenSource={() => {}}
      sourceHandles={new Map()}
      vaultScope="test"
      onAddFiles={() => {}}
      onFindDocuments={() => {}}
      onImportFromService={() => {}}
      onNewPage={onNewPage}
      report={report}
      /* The views and the index are the wiki half of the column; the switch above it decides. */
      segment="wiki"
      onSegmentChange={() => {}}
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
  writeLibraryIndexQuery("", "");
});

describe("the wiki half of the column is an index: a tool row, two views, the groups", () => {
  const rows = () => [...document.querySelectorAll("[data-index-frame][data-current] [data-index-row]")];

  it("replaces the groups with the matching pages while the filter holds a word, and restores them when cleared", async () => {
    mount(<Harness />);
    await waitFor(() => expect(rows()).toHaveLength(2));
    fireEvent.change(screen.getByTestId("library-search"), { target: { value: "b" } });
    await waitFor(() => expect(screen.getByTestId("wiki-index")).toHaveAttribute("data-state", "matches"));
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(screen.getByTestId("library-wiki-wiki/b")).toBeInTheDocument();
    expect(screen.getByTestId("library-search-matches").textContent).toContain("1 page");
    fireEvent.change(screen.getByTestId("library-search"), { target: { value: "" } });
    await waitFor(() => expect(screen.getByTestId("wiki-index")).toHaveAttribute("data-state", "index"));
    await waitFor(() => expect(rows()).toHaveLength(2));
  });

  it("starts a page from a title on Enter and hands the title back", () => {
    const onNewPage = vi.fn();
    mount(<Harness onNewPage={onNewPage} />);
    fireEvent.click(screen.getByTestId("library-new-page"));
    const title = screen.getByTestId("library-new-page-title");
    fireEvent.change(title, { target: { value: "Meeting notes" } });
    fireEvent.keyDown(title, { key: "Enter" });
    expect(onNewPage).toHaveBeenCalledWith("Meeting notes");
  });

  it("says before the press that a title names a page already here, and opens it instead of writing", () => {
    const onNewPage = vi.fn();
    const onSelect = vi.fn();
    const model = { ...MODEL, wikiPages: [{ ...MODEL.wikiPages[0]!, slug: "wiki/C", title: "C" }, { ...MODEL.wikiPages[0]!, slug: "wiki/refund-rules", title: "Refunds" }] } as LibraryUiModel;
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

  it("keeps a failed title for retry and Escape cancels without writing, returning focus", async () => {
    const onNewPage = vi.fn().mockResolvedValue(false);
    mount(<Harness onNewPage={onNewPage} />);
    const trigger = screen.getByTestId("library-new-page");
    trigger.focus();
    fireEvent.click(trigger);
    const title = screen.getByTestId("library-new-page-title");
    await waitFor(() => expect(title).toHaveFocus());
    expect(screen.getByRole("dialog", { name: "New wiki page" })).toHaveTextContent(
      "Markdown · draft",
    );
    expect(screen.getByRole("dialog", { name: "New wiki page" })).toHaveTextContent(
      "## Open questions",
    );
    fireEvent.change(title, { target: { value: "Retry me" } });
    expect(screen.getByRole("dialog", { name: "New wiki page" })).toHaveTextContent(
      "wiki/retry-me.md",
    );
    fireEvent.click(screen.getByTestId("library-new-page-make"));
    await waitFor(() => expect(onNewPage).toHaveBeenCalledWith("Retry me"));
    expect(title).toHaveValue("Retry me");
    expect(screen.getByTestId("library-new-page-row")).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("library-new-page-row")).not.toBeInTheDocument());
    expect(onNewPage).toHaveBeenCalledTimes(1);
    expect(trigger).toHaveFocus();
  });

  it("holds the index and its views only: no agent doors, no findings, no log lines, New page beside the filter", () => {
    mount(<Harness onNewPage={vi.fn()} />);
    for (const id of ["library-lint", "library-compile", "library-finding", "library-candidate", "library-write-mode", "library-file-answer", "library-wiki-log", "library-agent-missing"]) {
      expect(screen.queryByTestId(id)).toBeNull();
    }
    expect(screen.getByTestId("library-new-page")).toHaveAccessibleName("New page");
    expect(screen.getByTestId("library-search-box").parentElement!.contains(screen.getByTestId("library-new-page"))).toBe(true);
  });

  it("offers Check results always, saying it never ran until it did, and opens it on press", () => {
    const onOpen = vi.fn();
    mount(<Harness report={{ count: 0, open: false, onOpen }} />);
    const row = screen.getByTestId("library-open-report");
    expect(row).toHaveTextContent("Check results");
    expect(row).toHaveTextContent("Not run yet");
    cleanup();
    mount(<Harness report={{ count: 6, open: false, onOpen }} />);
    expect(screen.getByTestId("library-open-report")).toHaveTextContent("6");
    fireEvent.click(screen.getByTestId("library-open-report"));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("states when the log last changed, and Nothing yet before its first line", () => {
    mount(<Harness />);
    expect(screen.getByTestId("library-index-log")).toHaveTextContent("Nothing yet");
    cleanup();
    const logged = { ...MODEL, log: { lastCompile: { at: new Date().toISOString(), kind: "compile", summary: "", writer: "human" }, lastLint: null } } as unknown as LibraryUiModel;
    mount(<Harness model={logged} />);
    expect(screen.getByTestId("library-index-log")).toHaveTextContent("Just now");
  });

  /**
   * `running` and `unseen` are drawn from the prop and nowhere else; `LibraryPage`'s `choose` is where
   * seen lives. No e2e can reach `unseen: true` because the dock harness leaves `acp_start`
   * unanswered.
   */
  it("draws running, then unseen, and neither once the report has been read", () => {
    const onOpen = vi.fn();
    const draw = (report: ReportProp) => {
      mount(<Harness report={report} />);
      const row = screen.getByTestId("library-open-report");
      return {
        state: row.getAttribute("data-report-state"),
        running: screen.queryByTestId("library-report-running") !== null,
        unseen: screen.queryByTestId("library-report-unseen") !== null,
      };
    };

    expect(draw({ count: 6, open: false, onOpen })).toEqual({ state: null, running: false, unseen: false });
    cleanup();
    expect(draw({ count: 6, open: false, onOpen, running: true })).toEqual({ state: "running", running: true, unseen: false });
    cleanup();
    expect(draw({ count: 6, open: false, onOpen, unseen: true })).toEqual({ state: "unseen", running: false, unseen: true });
    cleanup();
    // A check in flight outranks a stale unseen mark: one row, one word.
    expect(draw({ count: 6, open: false, onOpen, running: true, unseen: true })).toEqual({ state: "running", running: true, unseen: false });
    cleanup();
    /* Reading it is what clears the mark: `LibraryPage` passes `unseen` as
       `reportUnseen && opened?.kind !== "report"`. */
    expect(draw({ count: 6, open: true, onOpen, unseen: false })).toEqual({ state: null, running: false, unseen: false });
  });
});

describe("a search whose matches sit on the other half of the switch", () => {
  function SourcesHarness({ model, onSegmentChange }: { model: LibraryUiModel; onSegmentChange: (segment: "sources" | "wiki") => void }) {
    const t = useTranslations("library");
    return (
      <LibrarySection
        model={model}
        selectedSlug={null}
        selectedSourcePath={null}
        onSelect={() => {}}
        onOpenSource={() => {}}
      sourceHandles={new Map()}
      vaultScope="test"
        onAddFiles={() => {}}
        onFindDocuments={() => {}}
        onImportFromService={() => {}}
        onNewPage={null}
        report={null}
        segment="sources"
        onSegmentChange={onSegmentChange}
        busy={false}
        t={t}
      />
    );
  }

  it("names the matches on the other list and switches there, instead of an empty list under a count", () => {
    const onSegmentChange = vi.fn();
    const model = {
      ...MODEL,
      sources: [{ path: "sources/quotes.csv", name: "quotes.csv", format: "csv", size: 10, state: "compiled", citedBy: [] }],
      wikiPages: [{ slug: "wiki/sash", title: "Sash frames", sourcePaths: [], createdBy: "agent:claude", compiledAt: null }],
    } as unknown as LibraryUiModel;
    render(
      <IntlProvider locale="en" messages={enMessages}>
        <SourcesHarness model={model} onSegmentChange={onSegmentChange} />
      </IntlProvider>,
    );
    fireEvent.change(screen.getByTestId("library-search"), { target: { value: "sash" } });
    expect(screen.getByTestId("library-search-matches")).toHaveTextContent("0 sources");
    const door = screen.getByTestId("library-search-other-half");
    expect(door).toHaveTextContent("Show 1 wiki page");
    fireEvent.click(door);
    expect(onSegmentChange).toHaveBeenCalledWith("wiki");
  });
});

describe("the Sources place inside the Wiki", () => {
  function PlaceHarness({ segment, onSegmentChange }: { segment: "sources" | "wiki"; onSegmentChange: (segment: "sources" | "wiki") => void }) {
    const t = useTranslations("library");
    return (
      <LibrarySection
        model={{ ...MODEL, sources: [{ path: "sources/a.md", name: "a.md", format: "md", size: 1, state: "compiled", citedBy: [] }] } as unknown as LibraryUiModel}
        selectedSlug={null}
        selectedSourcePath={null}
        onSelect={() => {}}
        onOpenSource={() => {}}
        sourceHandles={new Map()}
        vaultScope="test"
        onAddFiles={() => {}}
        onFindDocuments={() => {}}
        onImportFromService={() => {}}
        segment={segment}
        onSegmentChange={onSegmentChange}
        busy={false}
        t={t}
      />
    );
  }

  it("opens from a Sources row in the page index, with no switch beside the lists", () => {
    const onSegmentChange = vi.fn();
    mount(<PlaceHarness segment="wiki" onSegmentChange={onSegmentChange} />);
    expect(screen.queryByRole("radiogroup")).toBeNull();
    const row = screen.getByTestId("library-open-sources");
    expect(row).toHaveTextContent(enMessages.library.workspace.sources);
    fireEvent.click(row);
    expect(onSegmentChange).toHaveBeenCalledWith("sources");
  });

  it("leads back to the pages from its own first row", () => {
    const onSegmentChange = vi.fn();
    mount(<PlaceHarness segment="sources" onSegmentChange={onSegmentChange} />);
    const back = screen.getByTestId("library-sources-back");
    expect(back).toHaveTextContent(enMessages.library.workspace.wiki);
    fireEvent.click(back);
    expect(onSegmentChange).toHaveBeenCalledWith("wiki");
  });
});
