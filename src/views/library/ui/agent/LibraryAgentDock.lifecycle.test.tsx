import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { agentsEnded } from "@/tests/helpers/agents-ended";
import { waitFor } from "@/tests/helpers/wait-for";
import { IntlProvider } from "use-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import enMessages from "../../../../../messages/en.json";

/**
 * The dock with the real conversation panel: closing must not call `stopAcpSession`.
 * `bridge.stopped` is the call that ends the child process.
 */
const bridge = vi.hoisted(() => ({
  sent: [] as Array<Record<string, unknown>>,
  listener: null as ((line: string) => void) | null,
  stopped: [] as string[],
  started: 0,
}));

vi.mock("@/shared/lib/navigation/use-is-screen-on-show", () => {
  const isScreenOnShow = () => true;
  return { useIsScreenOnShow: () => isScreenOnShow };
});
vi.mock("@/shared/lib/agent-chat/tauri-acp-session", () => ({
  prepareAcpAdapter: async () => "ready",
  startAcpSession: async () => {
    bridge.started += 1;
    return `acp-${bridge.started}`;
  },
  sendAcpLine: async (_id: string, line: string) => {
    bridge.sent.push(JSON.parse(line));
  },
  stopAcpSession: async (id: string) => {
    bridge.stopped.push(id);
  },
  listenToAcpSession: async (
    _id: string,
    handlers: { onMessage?: (line: string) => void },
  ) => {
    bridge.listener = handlers.onMessage ?? null;
    return () => {
      bridge.listener = null;
    };
  },
}));

import { AcpChatPanelKeeper, AgentDockFrame } from "@/widgets/acp-chat-panel";
import { LibraryAgentDock } from "./LibraryAgentDock";

function emit(payload: unknown) {
  bridge.listener?.(JSON.stringify(payload));
}

function replyTo(method: string, result: unknown) {
  const call = [...bridge.sent].reverse().find((message) => message.method === method);
  emit({ jsonrpc: "2.0", id: call?.id, result });
}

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
    <IntlProvider locale="en" messages={enMessages}>
      <AcpChatPanelKeeper />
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
    </IntlProvider>
  );
}

/** Every other screen: the keeper above the routes stays, the Library is gone. */
function elsewhere() {
  return (
    <IntlProvider locale="en" messages={enMessages}>
      <AcpChatPanelKeeper />
    </IntlProvider>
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
  await waitFor(() => expect(bridge.sent.some((m) => m.method === "initialize")).toBe(true));
  replyTo("initialize", { protocolVersion: 1 });
  // The Library dock asks for the folder's latest conversation; this folder has none.
  await waitFor(() => expect(bridge.sent.some((m) => m.method === "session/list")).toBe(true));
  replyTo("session/list", { sessions: [] });
  await waitFor(() => expect(bridge.sent.some((m) => m.method === "session/new")).toBe(true));
  replyTo("session/new", { sessionId: "s-1" });
  await waitFor(() =>
    expect(screen.getByTestId("acp-chat-panel")).toHaveAttribute("data-acp-status", "ready"),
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

afterEach(async () => {
  /*
   * Unmount **before** the counters are cleared. Testing Library's automatic cleanup runs after
   * this hook, so the previous case's unmount — which really does stop the session — would land
   * its `acp_stop` in the next case's freshly emptied list and read as a close that killed the
   * adapter.
   */
  cleanup();
  await agentsEnded();
  bridge.sent = [];
  bridge.listener = null;
  bridge.stopped = [];
  bridge.started = 0;
  reportedStops.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("pressing X on the Library dock", () => {
  it("does not end the adapter process", async () => {
    const view = await openWithSession();
    view.close();
    await pastTheExitWindow();
    expect(bridge.stopped, "closing the dock killed the adapter — the 2026-09-08 report").toEqual(
      [],
    );
    expect(screen.getByTestId("acp-chat-panel")).toHaveAttribute("data-acp-status", "ready");
  });

  async function startTurn(text: string) {
    fireEvent.change(screen.getByRole("textbox"), { target: { value: text } });
    fireEvent.click(screen.getByTestId("acp-chat-send"));
    await waitFor(() => expect(bridge.sent.some((m) => m.method === "session/prompt")).toBe(true));
    await waitFor(() => expect(screen.getByTestId("acp-chat-panel")).toHaveAttribute("data-acp-status", "thinking"));
  }

  it("ends a turn that may write when the Library itself goes away", async () => {
    const view = await openWithSession();
    await startTurn("Rewrite the refund page");
    view.rerender(elsewhere());
    await waitFor(() => expect(bridge.stopped).toEqual(["acp-1"]));
  });

  it("keeps a running check's Stop working after the person switches agent", async () => {
    const view = await openWithSession();
    await startTurn(CHECK);
    view.rerender(dock(true, OTHER_RUNTIME));
    await act(async () => {});
    expect(bridge.stopped).toEqual([]);
    expect(reportedStops.get(OTHER_RUNTIME.id)).toBeNull();
    act(() => reportedStops.get(RUNTIME.id)?.());
    await waitFor(() => expect(bridge.sent.some((m) => m.method === "session/cancel")).toBe(true));
  });

  it("takes the hidden conversation out of the keyboard's and a screen reader's reach", async () => {
    const view = await openWithSession();
    const frame = screen.getByTestId("library-agent-dock-frame");
    expect(frame).not.toHaveAttribute("inert");
    view.close();
    await pastTheExitWindow();
    expect(frame).toContainElement(screen.getByTestId("acp-chat-panel"));
    expect(frame).toHaveAttribute("inert");
    expect(frame).toHaveAttribute("aria-hidden", "true");
  });
});

describe("the dock's resize handle", () => {
  it("widens the conversation on the left arrow and narrows it on the right, as a drag does", () => {
    render(dock(true));
    const handle = screen.getByTestId("acp-chat-resize");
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
      <IntlProvider locale="en" messages={enMessages}>
        <AgentDockFrame
          open={open}
          onClose={() => {}}
          chatWidth={{ width: 420, setWidth: () => {}, commitWidth: () => {} }}
          frameTestId="dock-frame"
          surfaceTestId="dock-surface"
          rightDock="test"
          eyebrowIcon={null}
          eyebrowLabel="Test"
        >
          {(sessionEnabled) => (
            <div data-message-box>
              <span data-testid="session-enabled">{String(sessionEnabled)}</span>
              <textarea aria-label="message" />
            </div>
          )}
        </AgentDockFrame>
      </IntlProvider>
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
