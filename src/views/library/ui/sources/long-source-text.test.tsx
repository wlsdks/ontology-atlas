import { act, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { IntlProvider, useTranslations } from "use-intl";
import { describe, expect, it, vi } from "vitest";

import { DRAWN_CHARS, DRAWN_LINES } from "@/shared/lib/library/drawn-part";
import type { SourcePassage, SourceUnit } from "@/shared/lib/library/source-text-client";
import type { CitedPlace } from "@/shared/lib/open-vault/library-protocol";

import en from "../../../../../messages/en.json";
import { lineCount, sourceLines } from "../../model/sources/source-lines";
import { WikiCitationPopover, type WikiCitationPopoverHandle } from "../wiki/WikiCitationPopover";
import { SourceText } from "./SourceText";

const client = vi.hoisted(() => ({ readSourcePassage: vi.fn() }));
vi.mock("@/shared/lib/library/source-text-client", () => client);

const ENDLESS = "word ".repeat(400_000);
const unit = (anchor: string, text: string): SourceUnit => ({ anchor, kind: "line", text });
const file = (count: number) => Array.from({ length: count }, (_, index) => unit(`l${index + 1}`, `Line ${index + 1}`));

function Text({ units, anchor = null, places = [], onOpenWiki = () => {} }: { units: SourceUnit[]; anchor?: string | null; places?: CitedPlace[]; onOpenWiki?: (slug: string) => void }) {
  const t = useTranslations("library");
  const lines = sourceLines(units);
  return <SourceText lines={lines} count={lineCount(lines)} anchor={anchor} places={places} onOpenWiki={onOpenWiki} locale="en" t={t} />;
}
const show = (node: React.ReactNode) => render(<IntlProvider locale="en" messages={en}>{node}</IntlProvider>);
const drawn = () => screen.getByTestId("library-source-lines");
const press = (testId: string) => act(async () => screen.getByTestId(testId).click());

/** One line of a source may be the whole file, so every place that draws one holds a bounded part of it. */
describe("a source longer than a screen draws", () => {
  it("shows its first lines, says of how many, and shows more on a press", async () => {
    show(<Text units={file(1_700)} />);
    expect(drawn().children).toHaveLength(DRAWN_LINES);
    expect(screen.getByTestId("library-source-part")).toHaveTextContent("Showing the first 800 lines of 1,700");
    await press("library-source-more");
    await press("library-source-more");
    expect(drawn().children).toHaveLength(1_700);
    expect(screen.queryByTestId("library-source-part")).toBeNull();
  });

  it("tells one line without end in characters, and draws a bounded part of it", () => {
    show(<Text units={[unit("l1", ENDLESS)]} />);
    expect(drawn().textContent!.length).toBeLessThan(DRAWN_CHARS + 100);
    expect(screen.getByTestId("library-source-part")).toHaveTextContent("Showing 100,000 characters of 2,000,000");
  });

  it("stands at a cited line far into the file, says where it begins, and offers the start", async () => {
    show(<Text units={file(5_000)} anchor="l3000" />);
    expect(screen.getByTestId("library-source-arrival")).toHaveTextContent("Line 3000");
    expect(screen.getByTestId("library-source-arrival")).toHaveFocus();
    expect(screen.getByTestId("library-source-part")).toHaveTextContent("Showing 800 lines from line 2,800, of 5,000");
    await press("library-source-from-start");
    expect(drawn().firstElementChild).toHaveTextContent("Line 1");
  });
});

describe("what a source shows of itself", () => {
  it("draws HTML as the words it is, never as a page", () => {
    show(<Text units={[unit("l1", "<script>alert(1)</script><b>bold</b>")]} />);
    expect(drawn()).toHaveTextContent("<script>alert(1)</script><b>bold</b>");
    expect(drawn().querySelector("script, b")).toBeNull();
  });

  it("marks each line a page cites with that page, and counts the others", async () => {
    const onOpenWiki = vi.fn();
    const page = (title: string) => ({ slug: `wiki/${title.toLowerCase()}`, title });
    show(<Text units={file(3)} onOpenWiki={onOpenWiki} places={[{ anchor: "l1", pages: [page("Refunds")] }, { anchor: "l3", pages: [page("Fees"), page("Refunds")] }]} />);
    const names = screen.getAllByTestId("library-source-cited-by");
    expect(names.map((one) => one.textContent)).toEqual(["Refunds", "Fees and 1 more"]);
    await act(async () => names[1]!.click());
    expect(onOpenWiki).toHaveBeenCalledWith("wiki/fees");
  });
});

it("keeps a citation's popover short when the lines beside the cited one have no end", async () => {
  client.readSourcePassage.mockResolvedValue({
    sha256: "x", format: "text", stopped: false, state: "resolved", candidates: [],
    before: [unit("l1", ENDLESS)], cited: [unit("l2", "The cited line.")], after: [unit("l3", ENDLESS)],
  } as unknown as SourcePassage);
  const popover = createRef<WikiCitationPopoverHandle>();
  show(<WikiCitationPopover ref={popover} rootPath="/vault" recordedHash={() => null} listedBytes={new Map()} canReveal={false} onOpenSource={() => {}} onReveal={() => {}} t={((key: string) => key) as never} />);
  const button = document.body.appendChild(document.createElement("button"));
  await act(async () => popover.current!.open({ path: "sources/log.txt", rawPath: "sources/log.txt", anchor: "l2" }, button));
  const panel = await screen.findByTestId("wiki-citation-popover");
  expect(panel).toHaveTextContent("The cited line.");
  expect(panel.textContent!.length).toBeLessThan(2_000);
  button.remove();
});
