import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { waitFor } from "@/tests/helpers/wait-for";
import { IntlProvider, useTranslations } from "use-intl";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import en from "../../../../../messages/en.json";
import type { SourcePassage } from "@/shared/lib/library/source-text-client";
import { clipLines, POPOVER_LINE_CHARS, WikiCitationPopover, type ReaderCitation, type WikiCitationPopoverHandle } from "./WikiCitationPopover";

const client = vi.hoisted(() => ({ readSourcePassage: vi.fn() }));
vi.mock("@/shared/lib/library/source-text-client", () => client);

const SHA256 = "a".repeat(64);
const PASSAGE: SourcePassage = {
  sha256: SHA256, mtimeMs: 1, byteLength: 39, format: "text", state: "resolved", unitCount: 3, candidates: [], stopped: false,
  before: [{ anchor: "l1", kind: "line", text: "First line." }],
  cited: [{ anchor: "l2", kind: "line", text: "The cited line." }],
  after: [{ anchor: "l3", kind: "line", text: "Third line." }],
};

function Harness({ popover, recorded = null, bytes = 100, onReveal = () => {} }: {
  popover: React.RefObject<WikiCitationPopoverHandle | null>;
  recorded?: string | null;
  bytes?: number;
  onReveal?: (path: string) => void;
}) {
  const t = useTranslations("library");
  return (
    <>
      <button type="button" data-testid="cite">cite</button>
      <WikiCitationPopover ref={popover} rootPath="/folder" recordedHash={() => recorded}
        listedBytes={new Map([["sources/a.txt", bytes]])} canReveal onOpenSource={() => {}} onReveal={onReveal} t={t} />
    </>
  );
}

function setup(options: { recorded?: string | null; bytes?: number; citation?: ReaderCitation; answer?: Partial<SourcePassage> } = {}) {
  // A read that finishes when the test says so.
  let finish: () => void = () => {};
  client.readSourcePassage.mockImplementation(() => new Promise((resolve) => { finish = () => resolve({ ...PASSAGE, ...options.answer }); }));
  const popover = createRef<WikiCitationPopoverHandle>();
  render(
    <IntlProvider locale="en" messages={en}>
      <Harness popover={popover} recorded={options.recorded ?? null} bytes={options.bytes} />
    </IntlProvider>,
  );
  const button = screen.getByTestId("cite") as HTMLButtonElement;
  const citation = options.citation ?? { path: "sources/a.txt", rawPath: "sources/a.txt", anchor: "l2" };
  const press = () => act(() => popover.current!.open(citation, button));
  return { press, button, finish: () => finish() };
}

afterEach(() => {
  client.readSourcePassage.mockReset();
  cleanup();
});

describe("the citation popover", () => {
  it("says a source changed only when the page recorded a hash that the bytes no longer match", async () => {
    for (const [recorded, changed] of [[null, false], [SHA256, false], ["b".repeat(64), true]] as const) {
      const { press, finish } = setup({ recorded });
      press();
      finish();
      const shown = await screen.findByTestId("wiki-citation-popover");
      await waitFor(() => expect(shown).toHaveAttribute("data-state", changed ? "changed" : "resolved"));
      expect(screen.queryByTestId("wiki-citation-changed") !== null).toBe(changed);
      cleanup();
    }
  });

  it("does not read a source listed above 5 MB, and offers the source instead", async () => {
    const { press } = setup({ bytes: 5_000_001 });
    press();
    expect(await screen.findByTestId("wiki-citation-too-large")).toHaveTextContent("This file is too large to show here.");
    expect(screen.getByTestId("wiki-citation-open-source")).toBeInTheDocument();
    expect(client.readSourcePassage).not.toHaveBeenCalled();
  });

  it("blames a change for a missing place only when the whole file was read, and names a PDF only for one", async () => {
    const { passage } = en.library.source;
    const nothing = { cited: [], before: [], after: [] };
    for (const [answer, testId, sentence] of [
      [{ state: "unresolved", stopped: true }, "wiki-citation-unresolved", passage.missingStopped],
      [{ state: "unresolved", stopped: false }, "wiki-citation-unresolved", passage.missing],
      [{ state: "no-text", format: "binary" }, "wiki-citation-no-text", passage.noTextOtherFormat],
      [{ state: "no-text", format: "pdf" }, "wiki-citation-no-text", passage.noText],
    ] as const) {
      const { press, finish } = setup({ answer: { ...nothing, ...answer } });
      press();
      finish();
      const said = await screen.findByTestId(testId);
      expect(said.textContent).toBe(sentence.replace("{anchor}", "l2").replace("{label}", "line 2"));
      cleanup();
    }
  });

  it("reads nothing for a citation the folder does not hold, and offers no press on it", async () => {
    const { press } = setup({ citation: { path: null, rawPath: "sources/a.txt", anchor: "l2" } });
    press();
    expect(await screen.findByTestId("wiki-citation-missing")).toHaveTextContent("This file is not in the folder.");
    expect(client.readSourcePassage).not.toHaveBeenCalled();
    expect(screen.queryByTestId("wiki-citation-reveal")).toBeNull();
    expect(screen.queryByTestId("wiki-citation-open-source")).toBeNull();
  });

  it("while a read is in flight, starts no second read on a second press, and one Escape cancels it without closing the reader", async () => {
    const { press, finish, button } = setup();
    press();
    press();
    expect(client.readSourcePassage).toHaveBeenCalledTimes(1);
    expect(button).toHaveAttribute("aria-expanded", "true");
    const reader = vi.fn();
    window.addEventListener("keydown", reader);
    const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    act(() => { window.dispatchEvent(escape); });
    expect(escape.defaultPrevented).toBe(true);
    expect(reader).not.toHaveBeenCalled();
    expect(button).toHaveFocus();
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
    expect(reader).toHaveBeenCalledTimes(1);
    window.removeEventListener("keydown", reader);
    // Closed before its read finished: no entry and no passage text are left behind.
    await act(async () => { finish(); await Promise.resolve(); });
    expect(screen.queryByTestId("wiki-citation-popover")).toBeNull();
    expect(document.body.textContent).not.toContain("The cited line.");
    expect(button).toHaveAttribute("aria-expanded", "false");
  });

  it("closed by a press elsewhere before its read finished, leaves nothing behind", async () => {
    const { press, finish } = setup();
    press();
    fireEvent.mouseDown(document.body);
    await act(async () => { finish(); await Promise.resolve(); });
    expect(screen.queryByTestId("wiki-citation-popover")).toBeNull();
    expect(document.body.textContent).not.toContain("The cited line.");
  });

  it("once shown, takes Escape for itself", async () => {
    const { press, finish } = setup();
    press();
    finish();
    await screen.findByTestId("wiki-citation-cited");
    const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    act(() => { window.dispatchEvent(escape); });
    expect(escape.defaultPrevented).toBe(true);
  });

  it("takes an Escape pressed in the same turn its passage is drawn", async () => {
    const { press, finish } = setup();
    press();
    const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    const drawn = new Promise<void>((resolve) => {
      const observer = new MutationObserver(() => {
        if (!document.querySelector('[data-testid="wiki-citation-cited"]')) return;
        observer.disconnect();
        window.dispatchEvent(escape);
        resolve();
      });
      observer.observe(document.body, { childList: true, subtree: true });
    });
    finish();
    await drawn;
    expect(escape.defaultPrevented).toBe(true);
  });
});

describe("clipping the cited lines", () => {
  it("bounds a megabyte line at 400 characters, then an ellipsis", () => {
    const line = "x".repeat(1_000_000);
    const { text } = clipLines([{ anchor: "l1", text: `${line}\nshort` }] as never, 12);
    const [first, second] = text.split("\n");
    expect(first).toHaveLength(POPOVER_LINE_CHARS + 1);
    expect(first!.endsWith("…")).toBe(true);
    expect(second).toBe("short");
  });

  it("never cuts a surrogate pair in half", () => {
    const line = `${"x".repeat(POPOVER_LINE_CHARS - 1)}😀tail`;
    const { text } = clipLines([{ anchor: "l1", text: line }] as never, 12);
    expect(text).toBe(`${"x".repeat(POPOVER_LINE_CHARS - 1)}…`);
  });
});
