import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { IntlProvider, useTranslations } from "use-intl";
import { createRef } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import en from "../../../../../messages/en.json";
import { SourcePassageSection } from "../../ui/sources/SourcePassageSection";
import { WikiCitationPopover, type WikiCitationPopoverHandle } from "../../ui/wiki/WikiCitationPopover";
import { useCitedPassage } from "./use-cited-passage";
import { useSourceOutline } from "./use-source-outline";

const client = vi.hoisted(() => ({ readSourcePassage: vi.fn(), readSourceOutline: vi.fn() }));
vi.mock("@/shared/lib/library/source-text-client", () => client);

const passageOf = (text: string) => ({ sha256: `sha of ${text}`, state: "resolved", cited: [{ anchor: "l3", kind: "line", text }], before: [], after: [], candidates: [] });
const outlineOf = (title: string) => ({ headings: [{ anchor: "l1", title }], sheets: [] });

/** Holds each reply until the test lands it, in whichever order it likes. */
function held(read: typeof client.readSourcePassage) {
  const replies: Array<{ land: (value: unknown) => Promise<void>; fail: (error: unknown) => Promise<void> }> = [];
  read.mockImplementation(() => new Promise((resolve, reject) => {
    replies.push({
      land: (value) => act(async () => { resolve(value); }),
      fail: (error) => act(async () => { reject(error); }),
    });
  }));
  return replies;
}

beforeEach(() => {
  client.readSourcePassage.mockReset();
  client.readSourceOutline.mockReset();
});

/** A folder update keeps an edited file's path, so only its listed time says it changed. */
describe("a source edited while its pane is open", () => {
  it("has its structure read again", async () => {
    client.readSourceOutline.mockResolvedValueOnce(outlineOf("First")).mockResolvedValueOnce(outlineOf("Second"));
    const { result, rerender } = renderHook(
      ({ mtime }) => useSourceOutline({ path: "sources/notes.md", rootPath: "/vault", mtime, enabled: true }),
      { initialProps: { mtime: 1 } },
    );
    await waitFor(() => expect(result.current?.outline?.headings[0]?.title).toBe("First"));
    rerender({ mtime: 2 });
    await waitFor(() => expect(result.current?.outline?.headings[0]?.title).toBe("Second"));
  });

  it("has its cited passage read again, and shows the hash of the bytes it came from", async () => {
    client.readSourcePassage.mockResolvedValueOnce(passageOf("old line")).mockResolvedValueOnce(passageOf("new line"));
    const citation = { path: "sources/notes.md", anchor: "l3" };
    const { result, rerender } = renderHook(
      ({ mtime }) => useCitedPassage({ citation, rootPath: "/vault", mtime, enabled: true }),
      { initialProps: { mtime: 1 } },
    );
    await waitFor(() => expect(result.current?.hash).toBe("sha of old line"));
    rerender({ mtime: 2 });
    await waitFor(() => expect(result.current?.passage?.cited[0]?.text).toBe("new line"));
    expect(result.current?.hash).toBe("sha of new line");
  });

  it("drops the earlier version's reply when it lands last", async () => {
    const replies = held(client.readSourcePassage);
    const citation = { path: "sources/notes.md", anchor: "l3" };
    const { result, rerender } = renderHook(
      ({ mtime }) => useCitedPassage({ citation, rootPath: "/vault", mtime, enabled: true }),
      { initialProps: { mtime: 1 } },
    );
    rerender({ mtime: 2 });
    await replies[1]!.land(passageOf("new line"));
    await replies[0]!.land(passageOf("old line"));
    expect(result.current?.passage?.cited[0]?.text).toBe("new line");
  });
});

describe("a reply for what is no longer open", () => {
  it("is dropped when another citation was pressed, answered or failed", async () => {
    const replies = held(client.readSourcePassage);
    const { result, rerender } = renderHook(
      ({ anchor }) => useCitedPassage({ citation: { path: "sources/notes.md", anchor }, rootPath: "/vault", enabled: true }),
      { initialProps: { anchor: "l3" } },
    );
    rerender({ anchor: "l9" });
    await replies[0]!.fail("source-damaged: no central directory");
    expect(result.current).toMatchObject({ anchor: "l9", phase: "reading", passage: null });
    await replies[1]!.land(passageOf("ninth line"));
    expect(result.current).toMatchObject({ anchor: "l9", phase: "ready" });
  });

  it("is dropped when another folder holds the same path, and the first folder's text leaves at once", async () => {
    const passages = held(client.readSourcePassage);
    const outlines = held(client.readSourceOutline);
    const citation = { path: "sources/notes.md", anchor: "l3" };
    const { result, rerender } = renderHook(
      ({ rootPath }) => ({
        passage: useCitedPassage({ citation, rootPath, mtime: 1, enabled: true }),
        outline: useSourceOutline({ path: citation.path, rootPath, mtime: 1, enabled: true }),
      }),
      { initialProps: { rootPath: "/first" } },
    );
    await passages[0]!.land(passageOf("first folder"));
    await outlines[0]!.land(outlineOf("First folder"));
    expect(result.current.passage?.phase).toBe("ready");
    rerender({ rootPath: "/second" });
    expect(result.current.passage).toMatchObject({ phase: "reading", passage: null, hash: null });
    expect(result.current.outline).toMatchObject({ phase: "reading", outline: null });
    expect(client.readSourcePassage).toHaveBeenLastCalledWith("/second", "sources/notes.md", "l3");
    expect(client.readSourceOutline).toHaveBeenLastCalledWith("/second", "sources/notes.md");
  });

  it("is dropped when another file was opened", async () => {
    const replies = held(client.readSourceOutline);
    const { result, rerender } = renderHook(
      ({ path }) => useSourceOutline({ path, rootPath: "/vault", mtime: 1, enabled: true }),
      { initialProps: { path: "sources/a.md" } },
    );
    rerender({ path: "sources/b.md" });
    await replies[1]!.land(outlineOf("B"));
    await replies[0]!.land(outlineOf("A"));
    expect(result.current).toMatchObject({ path: "sources/b.md", phase: "ready", outline: outlineOf("B") });
  });
});

describe("a pressed citation", () => {
  function Pane({ anchor }: { anchor: string }) {
    const t = useTranslations("library");
    const passage = useCitedPassage({ citation: { path: "sources/notes.md", anchor }, rootPath: "/vault", enabled: true });
    return <><button type="button">elsewhere</button>{passage ? <SourcePassageSection passage={passage} t={t} /> : null}</>;
  }
  const pane = (anchor: string) => <IntlProvider locale="en" messages={en}><Pane anchor={anchor} /></IntlProvider>;

  it("takes focus to its passage once the read settles, and a second citation takes it again", async () => {
    const replies = held(client.readSourcePassage);
    const { rerender } = render(pane("l3"));
    const section = () => screen.getByTestId("library-source-passage");
    expect(section()).not.toHaveFocus();
    await replies[0]!.land(passageOf("third line"));
    expect(section()).toHaveFocus();

    screen.getByRole("button", { name: "elsewhere" }).focus();
    rerender(pane("l9"));
    expect(section()).not.toHaveFocus();
    await replies[1]!.land(passageOf("ninth line"));
    expect(section()).toHaveFocus();
  });
});

describe("a citation popover closed before its read finished", () => {
  it("takes that Escape for itself, gives focus back to the citation and never arrives late", async () => {
    const replies = held(client.readSourcePassage);
    const popover = createRef<WikiCitationPopoverHandle>();
    function Page() {
      const t = useTranslations("library");
      return (
        <>
          <button type="button">cite</button>
          <WikiCitationPopover ref={popover} rootPath="/vault" recordedHash={() => null} listedBytes={new Map()} canReveal
            onOpenSource={() => {}} onReveal={() => {}} t={t} />
        </>
      );
    }
    render(<IntlProvider locale="en" messages={en}><Page /></IntlProvider>);
    const cite = screen.getByRole<HTMLButtonElement>("button", { name: "cite" });
    act(() => popover.current!.open({ path: "sources/notes.md", rawPath: "sources/notes.md", anchor: "l3" }, cite));

    const reader = vi.fn();
    window.addEventListener("keydown", reader);
    fireEvent.keyDown(document.body, { key: "Escape" });
    window.removeEventListener("keydown", reader);
    expect(reader).not.toHaveBeenCalled();
    expect(cite).toHaveFocus();

    await replies[0]!.land(passageOf("third line"));
    expect(screen.queryByTestId("wiki-citation-popover")).toBeNull();
  });
});
