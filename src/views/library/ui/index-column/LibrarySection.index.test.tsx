import { fireEvent, render, screen } from "@testing-library/react";
import { IntlProvider, useTranslations } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import enMessages from "../../../../../messages/en.json";
import { writeLibraryIndexQuery } from "@/shared/lib/preferences/library-preferences";
import type { LibraryUiModel } from "@/features/library";
import { libraryModel } from "@/tests/helpers/library-model-literal";
import { LibrarySection } from "./LibrarySection";

const pageRow = (slug: string, title: string) => ({ slug, title, sourcePaths: [], createdBy: "agent:claude", compiledAt: null });
const MODEL = libraryModel({ wikiPages: [pageRow("wiki/a", "A"), pageRow("wiki/b", "B")] });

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

describe("a new page never takes the file of a page already here", () => {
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
