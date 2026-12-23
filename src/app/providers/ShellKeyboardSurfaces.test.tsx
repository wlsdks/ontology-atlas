import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useClaimShellKey, type ShellKey } from "@/shared/lib/keyboard/shell-key-claims";
import { OPEN_SETTINGS_EVENT, requestShortcutSheet, requestSurfacesClose } from "@/shared/lib/keyboard/surface-requests";

const mocks = vi.hoisted(() => ({ blocking: false, realGuard: false }));

vi.mock("@/shared/lib/keyboard/use-destination-shortcuts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/lib/keyboard/use-destination-shortcuts")>();
  return {
    blockingSurfaceOpen: () => (mocks.realGuard ? actual.blockingSurfaceOpen() : mocks.blocking),
  };
});

vi.mock("@/widgets/shortcut-sheet", () => ({
  ShortcutSheet: ({ open, onClose }: { open: boolean; onClose: () => void }) =>
    open ? (
      <div role="dialog" aria-modal="true" data-testid="shell-sheet">
        <button type="button" onClick={onClose}>close</button>
      </div>
    ) : null,
}));

vi.mock("@/widgets/global-search", () => ({
  MountedGlobalSearch: ({ open, bindHotkey }: { open: boolean; bindHotkey?: boolean }) => (
    <div data-testid="shell-search" data-open={String(open)} data-bind-hotkey={String(Boolean(bindHotkey))} />
  ),
}));

import { ShellKeyboardSurfaces } from "./ShellKeyboardSurfaces";

function press(init: KeyboardEventInit) {
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
  });
}

/** A screen that answers these keys itself, like the map. */
function ClaimingScreen({ keys }: { keys: ShellKey[] }) {
  useClaimShellKey("search", keys.includes("search"));
  useClaimShellKey("shortcuts", keys.includes("shortcuts"));
  return null;
}

afterEach(() => {
  mocks.blocking = false;
  mocks.realGuard = false;
  document.querySelectorAll("[data-test-dialog]").forEach((domElement) => domElement.remove());
});

/** Another screen's dialog, drawn and laid out; `leaving` marks it the way its exit frames do. */
function otherDialog({ leaving }: { leaving: boolean }) {
  const divElement = document.createElement("div");
  divElement.setAttribute("role", "dialog");
  divElement.setAttribute("aria-modal", "true");
  divElement.setAttribute("data-test-dialog", "");
  divElement.getClientRects = (() => [{}] as unknown as DOMRectList) as typeof divElement.getClientRects;
  // `useExitLockout` pins this on the first frame of a framer exit (the `Dialog` primitive).
  if (leaving) divElement.style.pointerEvents = "none";
  document.body.append(divElement);
}

/** The sheet lists `?` and ⌘K on every screen, so the shell answers them wherever the rail stands. */
describe("ShellKeyboardSurfaces", () => {
  it("opens the shortcut sheet on ? and closes it on ? again", async () => {
    render(<ShellKeyboardSurfaces disabled={false} />);
    press({ key: "?", code: "Slash", shiftKey: true });
    expect(await screen.findByTestId("shell-sheet")).toBeInTheDocument();
    // The sheet is modal, and its own `?` still closes it, as its footer says.
    mocks.blocking = true;
    press({ key: "?", code: "Slash", shiftKey: true });
    expect(screen.queryByTestId("shell-sheet")).toBeNull();
  });

  it("does not stack the sheet over another open dialog", () => {
    mocks.blocking = true;
    render(<ShellKeyboardSurfaces disabled={false} />);
    press({ key: "?", code: "Slash", shiftKey: true });
    expect(screen.queryByTestId("shell-sheet")).toBeNull();
  });

  // A dialog in its exit motion does not block `?`.
  it("opens the sheet at once while another dialog is only leaving", async () => {
    mocks.realGuard = true;
    otherDialog({ leaving: true });
    render(<ShellKeyboardSurfaces disabled={false} />);
    press({ key: "?", code: "Slash", shiftKey: true });
    expect(await screen.findByTestId("shell-sheet")).toBeInTheDocument();
  });

  it("still keeps the sheet off a dialog that is really open", () => {
    mocks.realGuard = true;
    otherDialog({ leaving: false });
    render(<ShellKeyboardSurfaces disabled={false} />);
    press({ key: "?", code: "Slash", shiftKey: true });
    expect(screen.queryByTestId("shell-sheet")).toBeNull();
  });

  it("opens the search on ⌘K and on ⇧⌘K, mounting it only then, and binding its own key", async () => {
    render(<ShellKeyboardSurfaces disabled={false} />);
    // Nothing that derives the ontology is mounted before anyone searches.
    expect(screen.queryByTestId("shell-search")).toBeNull();
    press({ key: "K", code: "KeyK", metaKey: true, shiftKey: true });
    const search = await screen.findByTestId("shell-search");
    expect(search).toHaveAttribute("data-open", "true");
    expect(search).toHaveAttribute("data-bind-hotkey", "true");
  });

  it("opens the search from a text field, whose words stay", async () => {
    render(<><input aria-label="note" defaultValue="half a sen" /><ShellKeyboardSurfaces disabled={false} /></>);
    const field = screen.getByLabelText("note");
    fireEvent.keyDown(field, { key: "k", code: "KeyK", metaKey: true });
    expect(await screen.findByTestId("shell-search")).toHaveAttribute("data-open", "true");
    expect(field).toHaveValue("half a sen");
  });

  it("closes the sheet as the search opens, so two modal surfaces never stand at once", async () => {
    render(<ShellKeyboardSurfaces disabled={false} />);
    press({ key: "?", code: "Slash", shiftKey: true });
    expect(await screen.findByTestId("shell-sheet")).toBeInTheDocument();
    press({ key: "k", code: "KeyK", metaKey: true });
    expect(await screen.findByTestId("shell-search")).toHaveAttribute("data-open", "true");
    expect(screen.queryByTestId("shell-sheet")).toBeNull();
  });

  it("stands aside for a screen that answers the keys itself", () => {
    render(
      <>
        <ClaimingScreen keys={["search", "shortcuts"]} />
        <ShellKeyboardSurfaces disabled={false} />
      </>,
    );
    press({ key: "?", code: "Slash", shiftKey: true });
    press({ key: "k", code: "KeyK", metaKey: true });
    expect(screen.queryByTestId("shell-sheet")).toBeNull();
    expect(screen.queryByTestId("shell-search")).toBeNull();
  });

  it("stands aside for one key only when only that key is claimed", async () => {
    render(
      <>
        <ClaimingScreen keys={["search"]} />
        <ShellKeyboardSurfaces disabled={false} />
      </>,
    );
    press({ key: "k", code: "KeyK", metaKey: true });
    expect(screen.queryByTestId("shell-search")).toBeNull();
    press({ key: "?", code: "Slash", shiftKey: true });
    expect(await screen.findByTestId("shell-sheet")).toBeInTheDocument();
  });

  it("answers nothing where the rail does not stand", () => {
    render(<ShellKeyboardSurfaces disabled />);
    press({ key: "?", code: "Slash", shiftKey: true });
    press({ key: "k", code: "KeyK", metaKey: true });
    expect(screen.queryByTestId("shell-sheet")).toBeNull();
    expect(screen.queryByTestId("shell-search")).toBeNull();
  });

  it("asks for the settings sheet on ⌘, and Ctrl+,", () => {
    const onRequest = vi.fn((event: Event) => {
      (event as CustomEvent<{ claimed: boolean }>).detail.claimed = true;
    });
    window.addEventListener(OPEN_SETTINGS_EVENT, onRequest);
    render(<ShellKeyboardSurfaces disabled={false} />);
    press({ key: ",", code: "Comma", metaKey: true });
    press({ key: ",", code: "Comma", ctrlKey: true });
    expect(onRequest).toHaveBeenCalledTimes(2);
    window.removeEventListener(OPEN_SETTINGS_EVENT, onRequest);
  });

  it("does not ask for settings over another dialog or without the rail", () => {
    const onRequest = vi.fn();
    window.addEventListener(OPEN_SETTINGS_EVENT, onRequest);
    const { unmount } = render(<ShellKeyboardSurfaces disabled={false} />);
    mocks.blocking = true;
    press({ key: ",", code: "Comma", metaKey: true });
    unmount();
    mocks.blocking = false;
    render(<ShellKeyboardSurfaces disabled />);
    press({ key: ",", code: "Comma", metaKey: true });
    expect(onRequest).not.toHaveBeenCalled();
    window.removeEventListener(OPEN_SETTINGS_EVENT, onRequest);
  });

  it("opens the shortcut sheet on request while it is live", async () => {
    render(<ShellKeyboardSurfaces disabled={false} />);
    let claimed = false;
    act(() => {
      claimed = requestShortcutSheet();
    });
    expect(claimed).toBe(true);
    expect(await screen.findByTestId("shell-sheet")).toBeInTheDocument();
  });

  it("leaves a shortcut request unclaimed where a screen owns the sheet", () => {
    render(
      <>
        <ClaimingScreen keys={["shortcuts"]} />
        <ShellKeyboardSurfaces disabled={false} />
      </>,
    );
    let claimed = true;
    act(() => {
      claimed = requestShortcutSheet();
    });
    expect(claimed).toBe(false);
    expect(screen.queryByTestId("shell-sheet")).toBeNull();
  });

  it("leaves ? alone while a field has the keyboard", () => {
    render(
      <>
        <input aria-label="field" />
        <ShellKeyboardSurfaces disabled={false} />
      </>,
    );
    const field = screen.getByLabelText("field");
    act(() => {
      fireEvent.keyDown(field, { key: "?", code: "Slash", shiftKey: true });
    });
    expect(screen.queryByTestId("shell-sheet")).toBeNull();
  });

  it("closes the sheet and the search when an arrival from outside asks", () => {
    render(<ShellKeyboardSurfaces disabled={false} />);
    press({ key: "k", metaKey: true });
    expect(screen.getByTestId("shell-search")).toHaveAttribute("data-open", "true");
    act(() => requestSurfacesClose());
    expect(screen.getByTestId("shell-search")).toHaveAttribute("data-open", "false");
    press({ key: "?" });
    expect(screen.getByTestId("shell-sheet")).toBeInTheDocument();
    act(() => requestSurfacesClose());
    expect(screen.queryByTestId("shell-sheet")).toBeNull();
  });
});
