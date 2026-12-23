import { act, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { IntlProvider, useTranslations } from "use-intl";
import { describe, expect, it, vi } from "vitest";

import { DRAWN_CHARS, DRAWN_LINES } from "@/shared/lib/library/drawn-part";
import type { SourceOutline, SourcePassage, SourceUnit } from "@/shared/lib/library/source-text-client";

import en from "../../../../../messages/en.json";
import type { CitedPassageState } from "../../lib/sources/use-cited-passage";
import { WikiCitationPopover, type WikiCitationPopoverHandle } from "../wiki/WikiCitationPopover";
import { SourceOutlineSection } from "./SourceOutlineSection";
import { SourcePassageSection } from "./SourcePassageSection";

const client = vi.hoisted(() => ({ readSourcePassage: vi.fn() }));
vi.mock("@/shared/lib/library/source-text-client", () => client);

const ENDLESS = "word ".repeat(400_000);
const unit = (anchor: string, text: string): SourceUnit => ({ anchor, kind: "line", text });
const passageOf = (over: Partial<SourcePassage>) =>
  ({ sha256: "x", format: "text", stopped: false, state: "resolved", cited: [], before: [], after: [], candidates: [], ...over }) as SourcePassage;

function Pane({ passage }: { passage: SourcePassage }) {
  const t = useTranslations("library");
  const state = { path: "sources/log.txt", anchor: "l2", phase: "ready", passage, hash: "x", error: null } as CitedPassageState;
  return <SourcePassageSection passage={state} t={t} />;
}
function Outline({ outline }: { outline: SourceOutline }) {
  return <SourceOutlineSection outline={{ path: "sources/log.md", phase: "ready", outline, error: null }} onOpenPassage={() => {}} t={useTranslations("library")} />;
}
const show = (node: React.ReactNode) => render(<IntlProvider locale="en" messages={en}>{node}</IntlProvider>);

/** One line of a source may be the whole file, so every place that draws one holds a bounded part of it. */
describe("a source whose lines have no end", () => {
  it("shows the start of the cited passage with a little of its neighbours, and says how much", () => {
    const view = show(<Pane passage={passageOf({ before: [unit("l1", ENDLESS)], cited: [unit("l2", ENDLESS)], after: [unit("l3", ENDLESS)] })} />);
    expect(screen.getByTestId("library-source-passage-cited").textContent).toMatch(/^word word .*…$/);
    expect(view.container.textContent!.length).toBeLessThan(DRAWN_CHARS + 10_000);
    expect(screen.getByTestId("library-source-passage-part")).toHaveTextContent("100,000 of 2,000,000 characters");
  });

  it("bounds a cited heading's section of many paragraphs too, and says nothing of one shown whole", () => {
    const section = (count: number) => passageOf({ cited: Array.from({ length: count }, (_, index) => unit("h:fees", `Paragraph ${index}`)) });
    const long = show(<Pane passage={section(5_000)} />);
    expect(screen.getAllByTestId("library-source-passage-cited")).toHaveLength(DRAWN_LINES);
    expect(screen.queryByTestId("library-source-passage-part")).not.toBeNull();
    long.unmount();
    show(<Pane passage={section(3)} />);
    expect(screen.getAllByTestId("library-source-passage-cited")).toHaveLength(3);
    expect(screen.queryByTestId("library-source-passage-part")).toBeNull();
  });

  it("keeps a citation's popover short when the lines beside the cited one have no end", async () => {
    client.readSourcePassage.mockResolvedValue(passageOf({ before: [unit("l1", ENDLESS)], cited: [unit("l2", "The cited line.")], after: [unit("l3", ENDLESS)] }));
    const popover = createRef<WikiCitationPopoverHandle>();
    show(<WikiCitationPopover ref={popover} rootPath="/vault" recordedHash={() => null} listedBytes={new Map()} canReveal={false} onOpenSource={() => {}} onReveal={() => {}} t={((key: string) => key) as never} />);
    const button = document.body.appendChild(document.createElement("button"));
    await act(async () => popover.current!.open({ path: "sources/log.txt", rawPath: "sources/log.txt", anchor: "l2" }, button));
    const panel = await screen.findByTestId("wiki-citation-popover");
    expect(panel).toHaveTextContent("The cited line.");
    expect(panel.textContent!.length).toBeLessThan(2_000);
    button.remove();
  });

  it("lists a heading that has no end by its start", () => {
    show(<Outline outline={{ format: "text", unitCount: 1, headings: [{ anchor: "l1", title: ENDLESS }], sheets: [], unreadable: false, stopped: false } as unknown as SourceOutline} />);
    expect(screen.getByTestId("library-source-outline-row-l1").textContent!.length).toBeLessThan(1_000);
  });

  it("names a cited heading that has no end by its start", () => {
    const heading: SourceUnit = { anchor: "h:word", kind: "heading", text: ENDLESS };
    const pane = show(<Pane passage={passageOf({ cited: [heading] })} />);
    expect(pane.getByTestId("library-source-citation").textContent!.length).toBeLessThan(1_000);
  });
});
