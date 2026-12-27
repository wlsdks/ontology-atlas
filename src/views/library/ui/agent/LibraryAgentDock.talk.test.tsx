import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { inTalk, newClaude, resetPanel, say, waitFor } from "@/tests/helpers/panel-over-talk";

/** The dock with the real conversation panel over the talk: closing it ends no terminal, which `did.ended` tells. */
vi.mock("@/shared/lib/navigation/use-is-screen-on-show", () => {
  const isScreenOnShow = () => true;
  return { useIsScreenOnShow: () => isScreenOnShow };
});
import { AgentTalkPanelKeeper, AgentDockFrame } from "@/widgets/agent-talk-panel";
import { LibraryAgentDock } from "./LibraryAgentDock";

let claude: ReturnType<typeof newClaude>;
const ended = () => claude.talk.did.ended;

const RUNTIME = { id: "claude-acp", label: "Claude Agent" };
const OTHER_RUNTIME = { id: "codex-acp", label: "Codex" };
const reportedStops = new Map<string, (() => void) | null>();
const stopReporters = new Map(
  [RUNTIME, OTHER_RUNTIME].map((runtime) => [runtime.id, (stop: (() => void) | null) => reportedStops.set(runtime.id, stop)]),
);

const CHECK = "Check the wiki";
const checkOnly = (turn: { text: string }) => turn.text === CHECK;

const commitWidth = vi.fn();

function dock(open: boolean, runtime = RUNTIME) {
  return (
    <>
      <AgentTalkPanelKeeper />
      <LibraryAgentDock
        chatWidth={{ width: 420, setWidth: () => {}, commitWidth }}
        open={open}
        runtime={runtime}
        runtimes={[RUNTIME, OTHER_RUNTIME]}
        onRuntimeChange={() => {}}
        vaultRoot="/Users/probe/atlas"
        mcpServers={[{ name: "atlas-vault" }]}
        openingRequest={null}
        knownSlugs={new Set()}
        onClose={() => {}}
        turnReadOnly={checkOnly}
        onTurnStopChange={stopReporters.get(runtime.id)}
      />
    </>
  );
}

/** Every other screen: the keeper above the routes stays, the Library is gone. */
function elsewhere() {
  return (
    <>
      <AgentTalkPanelKeeper />
    </>
  );
}

/** Below `xl` the dock has no width transition to wait for, so the session starts on a frame. */
function narrowViewport() {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      onchange: null,
      dispatchEvent: () => false,
    }),
  });
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    callback(0);
    return 1;
  });
}

/** Opens the dock and takes the session all the way to ready, resuming nothing. */
async function openWithSession() {
  narrowViewport();
  const view = render(dock(true));
  await waitFor(() =>
    expect(screen.getByTestId("agent-talk-panel")).toHaveAttribute("data-talk-status", "ready"),
  );
  return {
    ...view,
    close: () => view.rerender(dock(false)),
    reopen: () => view.rerender(dock(true)),
  };
}

/**
 * The exit window has closed when the frame says `put-away` — the same fact the screen
 * shows. Sleeping 400 ms instead asserted `EXIT_WINDOW_MS` is under 400, which is a claim
 * about a constant this file does not read and a clock it cannot control.
 */
async function pastTheExitWindow() {
  await waitFor(() =>
    expect(
      screen.getByTestId("library-agent-dock-frame").getAttribute("data-dock-state"),
    ).toBe("put-away"),
  );
}

beforeEach(() => {
  claude = newClaude();
});
afterEach(async () => {
  await resetPanel();
  reportedStops.clear();
  vi.restoreAllMocks();
});

const startTurn = (text: string) => say(claude, text);

describe("pressing X on the Library dock", () => {
  it("does not end the terminal", async () => {
    const view = await openWithSession();
    await startTurn("Read the refund page");
    await inTalk(() => claude.finish());
    view.close();
    await pastTheExitWindow();
    expect(ended()).toEqual([]);
    expect(screen.getByTestId("agent-talk-panel")).toHaveAttribute("data-talk-status", "ready");
  });

  it("ends a turn that may write when the Library itself goes away", async () => {
    const view = await openWithSession();
    await startTurn("Rewrite the refund page");
    view.rerender(elsewhere());
    await waitFor(() => expect(ended()).toHaveLength(1));
  });

  it("keeps a running check's Stop working after the person switches agent", async () => {
    const view = await openWithSession();
    await startTurn(CHECK);
    view.rerender(dock(true, OTHER_RUNTIME));
    await act(async () => {});
    expect(ended()).toEqual([]);
    expect(reportedStops.get(OTHER_RUNTIME.id)).toBeNull();
    act(() => reportedStops.get(RUNTIME.id)?.());
    await waitFor(() => expect(claude.talk.did.stopped).toHaveLength(1));
  });

  it("takes the hidden conversation out of the keyboard's and a screen reader's reach", async () => {
    const view = await openWithSession();
    const frame = screen.getByTestId("library-agent-dock-frame");
    expect(frame).not.toHaveAttribute("inert");
    view.close();
    await pastTheExitWindow();
    expect(frame).toContainElement(screen.getByTestId("agent-talk-panel"));
    expect(frame).toHaveAttribute("inert");
    expect(frame).toHaveAttribute("aria-hidden", "true");
  });
});

describe("the dock's resize handle", () => {
  it("widens the conversation on the left arrow and narrows it on the right, as a drag does", () => {
    render(dock(true));
    const handle = screen.getByTestId("talk-resize");
    expect(handle.tabIndex).toBe(0);
    fireEvent.keyDown(handle, { key: "ArrowLeft" });
    expect(commitWidth.mock.lastCall?.[0]).toBeGreaterThan(420);
    fireEvent.keyDown(handle, { key: "ArrowRight" });
    expect(commitWidth.mock.lastCall?.[0]).toBeLessThan(420);
  });
});

describe("a dock another screen opens on its own frame", () => {
  function frameDock(open: boolean) {
    return (
      <>
        <AgentDockFrame
          open={open}
          onClose={() => {}}
          chatWidth={{ width: 420, setWidth: () => {}, commitWidth: () => {} }}
          frameTestId="dock-frame"
          surfaceTestId="dock-surface"
          rightDock="test"
          about="Test"
          agent={RUNTIME.label}
        >
          {(sessionEnabled) => (
            <div data-message-box>
              <span data-testid="session-enabled">{String(sessionEnabled)}</span>
              <textarea aria-label="message" />
            </div>
          )}
        </AgentDockFrame>
      </>
    );
  }

  // WebKit runs neither frames nor transitions in a window behind another.
  it("lets the session start in a window that draws nothing, so a turn pressed there is not lost", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
      matches: query === "(min-width: 1280px)", media: query, addEventListener: () => {}, removeEventListener: () => {},
    }) as unknown as MediaQueryList);
    vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 1);
    const view = render(frameDock(false));
    view.rerender(frameDock(true));
    expect(screen.getByTestId("session-enabled")).toHaveTextContent("false");
    await waitFor(() => expect(screen.getByTestId("session-enabled")).toHaveTextContent("true"));
  });

  it("over the page, focuses the message box once its entrance shows it", async () => {
    narrowViewport();
    let shown = false;
    const checkVisibility = vi.fn(() => shown);
    Object.defineProperty(HTMLElement.prototype, "checkVisibility", { configurable: true, value: checkVisibility });
    try {
      const view = render(frameDock(false));
      view.rerender(frameDock(true));
      await waitFor(() => expect(screen.getByTestId("session-enabled")).toHaveTextContent("true"));
      // The settled frame reaches the page before its effect runs, which tries the box, then listens.
      await waitFor(() => expect(checkVisibility).toHaveBeenCalled());
      expect(screen.getByRole("textbox")).not.toHaveFocus();
      shown = true;
      fireEvent.animationEnd(screen.getByTestId("dock-surface"));
      expect(screen.getByRole("textbox")).toHaveFocus();
    } finally {
      Reflect.deleteProperty(HTMLElement.prototype, "checkVisibility");
    }
  });
});
