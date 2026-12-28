import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { IntlProvider, useTranslations } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import koMessages from "../../../../../messages/ko.json";
import { LibraryEmptyFolderStage } from "./LibraryEmptyFolderStage";

// No router mounts here; the link is an anchor whose href names the address it opens.
vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));
import { useState } from "react";
import { clearArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory-store";
import type { DomainOpenLines } from "@/shared/contract/vault";
import type { SourceCandidate } from "@/shared/lib/vault-folder/native-vault/source-discovery-protocol";
import type { NoteVaultPick } from "@/shared/lib/vault-folder/native-vault/note-vault-protocol";

/** What the stage handed the window drop, so a test can report a dropped note vault. */
const drop = vi.hoisted(() => ({ onNoteVault: null as ((vault: NoteVaultPick) => void) | null, over: false }));
const folder = vi.hoisted(() => ({ openLines: [] as DomainOpenLines[] | null }));
vi.mock("../../model/sources/use-open-lines", () => ({ useOpenLines: () => folder.openLines }));
/** Without WebGL the drawing says so, and otherwise stands as an empty canvas. */
const drawing = vi.hoisted(() => ({ hasWebGL: true }));
vi.mock("../../expressive/constellation-scene", () => ({
  mountLibraryConstellation: () => (drawing.hasWebGL ? { setModel: () => undefined, dispose: () => undefined } : null),
}));
// Its reader is the documents' own; here it says which note it was given.
vi.mock("@/widgets/docs-vault", () => ({
  DocsVaultViewer: ({ doc }: { doc: { slug: string } }) => <article data-testid="note-text">{doc.slug}</article>,
}));
// The copy machinery is its own feature; this stage only words what the agent check answered.
vi.mock("@/features/library", () => ({
  copyNeedsConfirm: () => false,
  dismissSourceCopy: () => undefined,
  stopSourceCopy: () => undefined,
  useSourceCopy: () => null,
  useSourceDrop: ({ onNoteVault }: { onNoteVault: (vault: NoteVaultPick) => void }) => {
    drop.onNoteVault = onNoteVault;
    return { over: drop.over };
  },
  LargeCopyConfirm: () => null,
  SkippedFilesDialog: () => null,
  SourceCopyLine: () => null,
}));

const candidate = (rootPath: string, relativePath: string): SourceCandidate => ({
  rootPath, rootLabel: rootPath.split("/").at(-1)!, relativePath, name: relativePath.split("/").at(-1)!,
  extension: relativePath.split(".").at(-1)!, size: 2_048, mtime: 0,
});
const requested = vi.fn();

function sourcesWith(inFolder: SourceCandidate[] = [], elsewhere: SourceCandidate[] = []) {
  return {
    runDiscovery: async () => undefined,
    sourceImportFeedback: "idle",
    handleAddFiles: () => undefined,
    handleFindDocuments: () => undefined,
    handleShowFoundDocuments: () => undefined,
    found: { isKnown: true, inFolder, elsewhere, inFolderSummary: inFolder.length > 0 ? { count: inFolder.length, truncated: false, folders: [] } : null },
    fileManager: "finder",
    startCopy: vi.fn(),
    copyRequestOf: (picked: SourceCandidate[]) => {
      requested(picked.map((row) => `${row.rootPath}/${row.relativePath}`));
      return null;
    },
    handleRevealSourcesFolder: () => undefined,
    revealFile: () => undefined,
    vaultScope: "/vault",
  } as unknown as StageSources;
}
type StageSources = Parameters<typeof LibraryEmptyFolderStage>[0]["sources"];
const sources = sourcesWith();

const note = (slug: string, title: string) => ({ slug, path: `${slug}.md`, title, tags: [], frontmatter: {}, updatedAt: "", linksOut: [] });

type StageProps = {
  agentConnected?: boolean;
  agentChecking?: boolean;
  busy?: boolean;
  wikiOnly?: boolean;
  held?: StageSources;
  onNoteVault?: (vault: NoteVaultPick) => void;
};

function Stage({ agentConnected = true, agentChecking = false, busy = false, wikiOnly = false, held = sources, onNoteVault = () => undefined }: StageProps) {
  const t = useTranslations("library");
  const [tools, setTools] = useState<HTMLElement | null>(null);
  return (
    <>
      <div ref={setTools} />
      <LibraryEmptyFolderStage
        t={t}
        handle={{ name: "shop-vault" } as FileSystemDirectoryHandle}
        nativeVaultRootPath="/vault"
        busy={busy}
        openImport={() => undefined}
        onNoteVault={onNoteVault}
        conversationDoor={null}
        toolsHost={tools}
        sources={held}
        reader={{
          docs: [note("notes/plan", "가을 기획"), note("notes/minutes", "회의록")],
          vaultSlugs: new Set(), getDocContent: async () => "", resolveImage: undefined, openDocument: () => undefined,
        }}
        folderStamp={null}
        agentConnected={agentConnected}
        agentChecking={agentChecking}
        wikiOnly={wikiOnly}
      />
    </>
  );
}

const shown = (props: StageProps) => (
  <IntlProvider locale="ko" messages={koMessages}>
    <Stage {...props} />
  </IntlProvider>
);
const mount = (props: StageProps = {}) => render(shown(props));

beforeEach(() => {
  drop.over = false;
  drawing.hasWebGL = true;
  folder.openLines = [];
  requested.mockClear();
  clearArrivalMemory();
});

describe("a note vault dropped on the empty stage", () => {
  const vault: NoteVaultPick = { vaultKey: "note-vault-1", name: "obsidian-vault" };

  it("goes to its confirm and copies nothing", () => {
    const onNoteVault = vi.fn();
    mount({ onNoteVault });
    act(() => drop.onNoteVault?.(vault));
    expect(onNoteVault).toHaveBeenCalledWith(vault);
    expect(sources.startCopy).not.toHaveBeenCalled();
    expect(screen.queryByTestId("library-copy-notice")).toBeNull();
  });
});

describe("a folder that holds nothing to go by", () => {
  it("leads with the drawing and the act under it, and the drawing leaves where it cannot be drawn", async () => {
    drawing.hasWebGL = false;
    mount();
    expect(screen.getByRole("heading", { name: "가지고 있는 자료를 넣으세요" })).toBeVisible();
    expect(screen.getByTestId("library-start-add-files")).toBeEnabled();
    await waitFor(() => expect(screen.queryByTestId("library-start-art")).toBeNull());
    expect(screen.getByTestId("library-start-add-files")).toBeEnabled();
  });

  it("says when no agent is connected, and names the way to one", () => {
    mount({ agentConnected: false });
    expect(screen.getByTestId("library-start-agent-note")).toHaveTextContent("에이전트는 나중에 연결해도 돼요. 에이전트 연결");
  });

  it("draws nothing until the folder has answered", () => {
    const { rerender } = mount({ held: { ...sources, found: { ...sources.found, isKnown: false } } });
    expect(screen.queryByTestId("library-start-stage")).toBeNull();
    rerender(shown({}));
    expect(screen.getByTestId("library-start-art")).toBeInTheDocument();
  });

  it("asks for sources beside the pages of a wiki without the drawing", () => {
    mount({ wikiOnly: true });
    expect(screen.queryByTestId("library-start-art")).toBeNull();
    expect(screen.getByTestId("library-start-add-files")).toBeEnabled();
  });
});

describe("a folder that already holds documents", () => {
  const inFolder = [candidate("/vault", "notes/plan.md"), candidate("/vault", "notes/minutes.md"), candidate("/vault", "inbox/Requirements.pdf")];
  const elsewhere = [candidate("/code/till", "docs/spec.pdf")];
  const held = sourcesWith(inFolder, elsewhere);
  const row = (path: string) => document.querySelector<HTMLElement>(`[data-row="${path}"]`)!;

  it("reads the first on the sheet, with every one of the folder's own ticked and a code folder's not", () => {
    mount({ held });
    expect(screen.queryByTestId("library-start-art")).toBeNull();
    expect(screen.getByTestId("note-text")).toHaveTextContent("notes/plan");
    expect(screen.getByRole("heading", { name: "이 문서 3개를 자료로 넣을까요?" })).toBeVisible();
    expect(within(screen.getByTestId("library-found-code-folder")).getByRole("checkbox")).not.toBeChecked();
    fireEvent.click(screen.getByTestId("library-found-copy-all"));
    expect(requested).toHaveBeenCalledWith(inFolder.map((found) => `/vault/${found.relativePath}`));
  });

  it("opens a document from its row and ticks it with Space or its box", () => {
    mount({ held });
    fireEvent.click(row("/vault/notes/minutes.md"));
    expect(screen.getByTestId("note-text")).toHaveTextContent("notes/minutes");
    expect(screen.getByRole("heading", { name: "이 문서 3개를 자료로 넣을까요?" })).toBeVisible();
    fireEvent.keyDown(row("/vault/notes/minutes.md"), { key: " " });
    expect(row("/vault/notes/minutes.md")).toHaveAccessibleName("회의록, 2.0 KB, 고르지 않음");
    fireEvent.click(screen.getByRole("checkbox", { name: "가을 기획 고르기" }));
    expect(screen.getByTestId("note-text")).toHaveTextContent("notes/minutes");
    fireEvent.click(screen.getByTestId("library-found-copy-all"));
    expect(requested).toHaveBeenCalledWith(["/vault/inbox/Requirements.pdf"]);
  });

  it("has one stop for the keyboard, and the arrows read on", () => {
    mount({ held });
    const list = screen.getByTestId("library-found-documents");
    expect([...list.querySelectorAll("button, input")].filter((control) => (control as HTMLElement).tabIndex === 0)).toHaveLength(1);
    row("/vault/notes/plan.md").focus();
    fireEvent.keyDown(row("/vault/notes/plan.md"), { key: "ArrowDown" });
    expect(row("/vault/notes/minutes.md")).toHaveFocus();
    expect(screen.getByTestId("note-text")).toHaveTextContent("notes/minutes");
  });

  it("offers nothing to copy once all are taken out, and all at once again", () => {
    mount({ held });
    fireEvent.click(screen.getByTestId("library-found-all"));
    expect(screen.getByRole("heading", { name: "고른 문서가 없어요" })).toBeVisible();
    expect(screen.getByTestId("library-found-copy-all")).toBeDisabled();
    expect(screen.getByTestId("library-found-all")).toHaveTextContent("모두 고르기");
    fireEvent.click(screen.getByTestId("library-found-all"));
    expect(screen.getByTestId("library-found-copy-all")).toBeEnabled();
  });

  it("names a file the reader cannot draw, and shows one of the folder in the Finder but not a code folder's", () => {
    mount({ held });
    fireEvent.click(row("/vault/inbox/Requirements.pdf"));
    expect(screen.getByTestId("library-found-facts")).toHaveTextContent("Requirements.pdf형식PDF크기2.0 KB");
    expect(screen.getByTestId("library-found-reveal")).toBeVisible();
    fireEvent.click(row("/code/till/docs/spec.pdf"));
    expect(screen.getByTestId("library-found-facts")).toHaveTextContent("till/docs/spec.pdf");
    expect(screen.queryByTestId("library-found-reveal")).toBeNull();
  });

  it("comes back to the document and the ticks it was left with", () => {
    const { unmount } = mount({ held });
    fireEvent.click(row("/vault/notes/minutes.md"));
    fireEvent.keyDown(row("/vault/notes/minutes.md"), { key: " " });
    unmount();
    mount({ held });
    expect(screen.getByTestId("note-text")).toHaveTextContent("notes/minutes");
    expect(screen.getByRole("heading", { name: "이 문서 2개를 자료로 넣을까요?" })).toBeVisible();
  });

  it("says what a drop does while files are over the window", () => {
    drop.over = true;
    mount({ held });
    expect(screen.getByRole("heading", { name: "놓으면 sources 폴더로 복사해요" })).toBeVisible();
    expect(screen.getByTestId("library-drop-edge")).toBeInTheDocument();
  });
});

describe("a folder whose documents say what they do not know", () => {
  const group = (name: string | null, count: number): DomainOpenLines => ({
    domain: name === null ? null : { slug: `domains/${name}`, name },
    lines: Array.from({ length: count }, (_, index) => ({ slug: `capabilities/${name}-${index}`, concept: `${name} 개념`, line: index + 7, statement: `${name} ${index}번은 모릅니다.`, section: "확인하지 못한 것" })),
  });
  const row = (name: string) => screen.getByRole("button", { name });
  const headings = () => screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent);
  const lines = () => within(screen.getByTestId("library-open-lines")).getAllByRole("link");
  beforeEach(() => {
    folder.openLines = [group("결제", 3), group("배송", 2), group(null, 1)];
    // jsdom lays nothing out and has neither.
    Element.prototype.scrollIntoView = vi.fn();
    Element.prototype.scrollTo = vi.fn();
  });

  it("lists them by domain and asks for the document that answers them, without the drawing", () => {
    mount();
    expect(screen.queryByTestId("library-start-art")).toBeNull();
    expect(within(screen.getByTestId("library-open-domains")).getAllByRole("button").map((button) => button.getAttribute("aria-label")))
      .toEqual(["결제, 모르는 것 3개", "배송, 모르는 것 2개", "도메인 없음, 모르는 것 1개"]);
    expect(row("결제, 모르는 것 3개")).toHaveAttribute("aria-current", "true");
    expect(headings()).toEqual(["이 폴더가 모르는 것", "답이 적힌 자료가 있으면 넣으세요", "결제 문서들이 아직 모른다고 적은 것", "배송", "도메인 없음"]);
    expect(screen.getByTestId("library-start-add-files")).toBeEnabled();
    expect(screen.getByTestId("library-start-import")).toBeEnabled();
  });

  it("opens a line's document at its section, with the way back to the Wiki", () => {
    mount();
    const address = decodeURIComponent(lines()[0]!.getAttribute("href")!);
    expect(address).toContain("slug=capabilities/결제-0");
    expect(address).toContain("via=wiki");
    expect(address).toMatch(/#확인하지-못한-것$/);
  });

  it("begins the column at a chosen domain, and comes back to it", () => {
    const { unmount } = mount();
    row("결제, 모르는 것 3개").focus();
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(row("배송, 모르는 것 2개")).toHaveFocus();
    expect(screen.getByTestId("library-open-reading")).toHaveTextContent("배송");
    expect(headings().slice(2)).toEqual(["배송 문서들이 아직 모른다고 적은 것", "도메인 없음"]);
    expect(screen.getByTestId("library-open-on-map")).toBeInTheDocument();
    unmount();
    mount();
    expect(screen.getByTestId("library-open-reading")).toHaveTextContent("배송");
    fireEvent.click(row("도메인 없음, 모르는 것 1개"));
    expect(screen.queryByTestId("library-open-on-map")).toBeNull();
  });

  it("chooses the domain whose name was scrolled past, and stays at the one the column begins at above it", () => {
    mount();
    const scroller = screen.getByTestId("library-start-text");
    const name = scroller.querySelector<HTMLElement>('[data-domain-name="domains/배송"]')!;
    const top = vi.spyOn(name, "getBoundingClientRect");
    const at = (y: number) => {
      top.mockReturnValue({ top: y } as DOMRect);
      const last = scroller.querySelector<HTMLElement>('[data-domain-name=""]')!;
      vi.spyOn(last, "getBoundingClientRect").mockReturnValue({ top: y + 500 } as DOMRect);
      fireEvent.scroll(scroller);
      return screen.getByTestId("library-open-reading").textContent;
    };
    expect(at(400)).toBe("결제");
    expect(at(10)).toBe("배송");
    expect(vi.mocked(Element.prototype.scrollIntoView).mock.contexts).toEqual([row("배송, 모르는 것 2개")]);
    expect(headings()[2]).toBe("결제 문서들이 아직 모른다고 적은 것");
    expect(at(400)).toBe("결제");
  });

  it("draws a long list a part at a time, and more as its end comes near", () => {
    let near: (() => void) | null = null;
    vi.stubGlobal("IntersectionObserver", class {
      constructor(tell: (entries: { isIntersecting: boolean }[]) => void) { near = () => tell([{ isIntersecting: true }]); }
      observe() { return undefined; }
      disconnect() { return undefined; }
    });
    folder.openLines = [group("결제", 100), group("배송", 30)];
    mount();
    expect(lines()).toHaveLength(60);
    act(() => near!());
    expect(lines()).toHaveLength(120);
    act(() => near!());
    expect(lines()).toHaveLength(130);
    vi.unstubAllGlobals();
  });

  it("leaves the page to documents the folder holds, and to the drawing below three lines", () => {
    const { unmount } = mount({ held: sourcesWith([candidate("/vault", "notes/plan.md")]) });
    expect(screen.queryByTestId("library-open-lines")).toBeNull();
    unmount();
    folder.openLines = [group("결제", 2)];
    mount();
    expect(screen.getByTestId("library-start-art")).toBeInTheDocument();
  });
});
