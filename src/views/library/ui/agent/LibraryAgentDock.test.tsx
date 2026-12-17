import { act, fireEvent, render, screen } from "@testing-library/react";
import { waitFor } from "@/tests/helpers/wait-for";
import { IntlProvider } from "use-intl";
import type { ComponentProps, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import enMessages from "../../../../../messages/en.json";
import { LibraryAgentDock } from "./LibraryAgentDock";

const sessionEnabledSeen: boolean[] = [];
const terminalToolCallbacks: unknown[] = [];

vi.mock("@/widgets/acp-chat-panel", () => ({
  AcpChatPanel: ({
    sessionEnabled,
    resumeLatest,
    onTerminalToolObservation,
    systemPromptAppendix,
    beforeComposer,
  }: {
    sessionEnabled?: boolean;
    resumeLatest?: boolean;
    onTerminalToolObservation?: unknown;
    systemPromptAppendix?: string | null;
    beforeComposer?: ReactNode;
  }) => {
    sessionEnabledSeen.push(sessionEnabled === true);
    terminalToolCallbacks.push(onTerminalToolObservation);
    return (
      <div
        data-testid="chat-panel"
        data-session-enabled={sessionEnabled ? "true" : "false"}
        data-resume-latest={resumeLatest ? "true" : "false"}
        data-system-prompt-appendix={systemPromptAppendix ?? ""}
      >
        {beforeComposer}
      </div>
    );
  },
  AcpChatResizeHandle: () => null,
  AcpDockHeader: () => null,
  useChatWidth: () => ({ width: 420, setWidth: () => {}, commitWidth: () => {} }),
}));

const RUNTIME = { id: "claude-acp", label: "Claude Agent" };

function dock(
  open: boolean,
  onTerminalToolObservation?: () => void,
  extra: Partial<ComponentProps<typeof LibraryAgentDock>> = {},
) {
  return (
    <IntlProvider locale="en" messages={enMessages}>
      <LibraryAgentDock
        {...extra}
        chatWidth={{ width: 420, setWidth: () => {}, commitWidth: () => {} }}
        open={open}
        runtime={RUNTIME}
        runtimes={[RUNTIME]}
        onRuntimeChange={() => {}}
        vaultRoot="/Users/probe/atlas"
        mcpServers={[]}
        openingRequest={{ kind: "lint", text: "Check the wiki", nonce: 1 }}
        knownSlugs={new Set()}
        onClose={() => {}}
        onTerminalToolObservation={onTerminalToolObservation}
      />
    </IntlProvider>
  );
}

function mount(width: "wide" | "narrow") {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: width === "wide" && query.includes("1280"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      onchange: null,
      dispatchEvent: () => false,
    }),
  });
  const view = render(dock(true));
  return { ...view, close: () => view.rerender(dock(false)), reopen: () => view.rerender(dock(true)) };
}

afterEach(() => {
  sessionEnabledSeen.length = 0;
  terminalToolCallbacks.length = 0;
  vi.restoreAllMocks();
});

describe("a dock mounted while already open", () => {
  /*
   * A dock mounted already open is born at full width, so no width transition ends; the session must
   * not wait on `transitionend`.
   */
  it("enables the session when opened with no request at all — the Conversation chip", async () => {
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      callback(0);
      return 1;
    });
    const { getByTestId } = mount("wide");
    await act(async () => {});
    expect(getByTestId("chat-panel").getAttribute("data-session-enabled")).toBe("true");
  });

  it("still enables below xl, where the overlay never reflows", async () => {
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      callback(0);
      return 1;
    });
    const { getByTestId } = mount("narrow");
    await act(async () => {});
    expect(getByTestId("chat-panel").getAttribute("data-session-enabled")).toBe("true");
  });
});

describe("an opening starts its entrance before the conversation mounts", () => {
  it("opens the frame in the press's own render and mounts the panel on a later frame", () => {
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      frames.push(callback);
      return frames.length;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
    const view = render(dock(false));
    view.rerender(dock(true));
    expect(view.getByTestId("library-agent-dock-frame").getAttribute("data-dock-state")).toBe("open");
    expect(view.getByTestId("library-agent-dock")).toBeInTheDocument();
    expect(view.queryByTestId("chat-panel")).toBeNull();

    act(() => {
      for (const frame of frames.splice(0)) frame(0);
    });
    expect(view.getByTestId("chat-panel")).toBeInTheDocument();
  });
});

describe("terminal tool observations", () => {
  it("forwards the Library receipt bridge to its chat panel", () => {
    const callback = () => {};
    render(dock(true, callback));
    expect(terminalToolCallbacks).toContain(callback);
  });
});

/**
 * `Surface` unmounts its children after the exit window and the panel's session stops on unmount, so
 * these cases measure the mount.
 */
describe("closing the dock puts the conversation away", () => {
  function settleFrames() {
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      callback(0);
      return 1;
    });
  }

  /**
   * The exit window has closed when the frame says `put-away` — the same fact the screen
   * shows. Sleeping 400 ms instead asserted `EXIT_WINDOW_MS` is under 400, which is a
   * claim about a constant the test does not read and a clock it cannot control.
   */
  async function pastTheExitWindow(view: ReturnType<typeof mount>) {
    await waitFor(() =>
      expect(
        view.getByTestId("library-agent-dock-frame").getAttribute("data-dock-state"),
      ).toBe("put-away"),
    );
  }

  it("keeps the panel mounted after the exit window has closed", async () => {
    settleFrames();
    const view = mount("narrow");
    await act(async () => {});
    view.close();
    await pastTheExitWindow(view);
    expect(view.queryByTestId("chat-panel")).not.toBeNull();
  });

  it("puts the shut frame out of reach — hidden is not the same as unreachable", async () => {
    settleFrames();
    const view = mount("narrow");
    await act(async () => {});
    const frame = view.getByTestId("library-agent-dock-frame");
    expect(frame.hasAttribute("inert")).toBe(false);
    expect(frame.getAttribute("aria-hidden")).toBeNull();
    view.close();
    await pastTheExitWindow(view);
    expect(frame.hasAttribute("inert")).toBe(true);
    expect(frame.getAttribute("aria-hidden")).toBe("true");
  });

  it("hands the session back on reopening rather than building a second one", async () => {
    settleFrames();
    const view = mount("narrow");
    await act(async () => {});
    const panel = view.getByTestId("chat-panel");
    view.close();
    await pastTheExitWindow(view);
    view.reopen();
    await act(async () => {});
    // The same DOM node, so React never unmounted it — the ACP session behind it is the one
    // the person left running.
    expect(view.getByTestId("chat-panel")).toBe(panel);
    expect(view.getByTestId("library-agent-dock-frame").getAttribute("data-dock-state")).toBe(
      "open",
    );
    expect(view.getByTestId("chat-panel").getAttribute("data-session-enabled")).toBe("true");
  });

  it("draws nothing at all before the first opening", () => {
    settleFrames();
    const view = render(dock(false));
    expect(view.queryByTestId("chat-panel")).toBeNull();
    expect(view.getByTestId("library-agent-dock-frame").getAttribute("data-dock-state")).toBe(
      "empty",
    );
  });

  it("asks the panel to reopen on the folder's latest conversation", async () => {
    settleFrames();
    const view = mount("narrow");
    await act(async () => {});
    expect(view.getByTestId("chat-panel").getAttribute("data-resume-latest")).toBe("true");
  });
});

/**
 * The citation rule rides on the session so Save answer is not refused as `no-cited-fact`; a refusal
 * stays under the chip.
 */
describe("the Library's own paragraph and the filing refusal", () => {
  it("hands the citation rule to the session with every conversation", () => {
    mount("wide");
    render(dock(true));
    // Earlier cases leave their panels mounted; the one this case rendered is the last.
    const appendix = screen.getAllByTestId("chat-panel").at(-1)?.getAttribute("data-system-prompt-appendix") ?? "";
    expect(appendix).toMatch(/\[\[src:sources\/<file>#p<page>\]\]/);
    expect(appendix).toMatch(/read_source/);
  });

  it("keeps the last refusal under the save chip", () => {
    mount("wide");
    render(dock(true, undefined, { onFileAnswer: () => {}, fileAnswerNote: "Not saved: no cited fact." }));
    expect(screen.getAllByTestId("library-file-answer").at(-1)).toBeInTheDocument();
    expect(screen.getAllByTestId("library-file-answer-note").at(-1)).toHaveTextContent("Not saved: no cited fact.");
  });

  it("shows no note when nothing was refused", () => {
    mount("wide");
    render(dock(true, undefined, { onFileAnswer: () => {} }));
    expect(screen.queryByTestId("library-file-answer-note")).toBeNull();
  });
});

describe("Escape in the open dock", () => {
  it("puts the dock away, unless the composer inside claimed the key for a draft", async () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: (query: string) => ({ matches: query.includes("1280"), media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, onchange: null, dispatchEvent: () => false }),
    });
    const onClose = vi.fn();
    render(
      <IntlProvider locale="en" messages={enMessages}>
        <LibraryAgentDock
          chatWidth={{ width: 420, setWidth: () => {}, commitWidth: () => {} }}
          open
          runtime={RUNTIME}
          runtimes={[RUNTIME]}
          onRuntimeChange={() => {}}
          vaultRoot="/Users/probe/atlas"
          mcpServers={[]}
          openingRequest={{ kind: "lint", text: "Check the wiki", nonce: 1 }}
          knownSlugs={new Set()}
          onClose={onClose}
        />
      </IntlProvider>,
    );
    const inside = await screen.findByTestId("chat-panel");
    // The composer claims Escape over a draft by preventing its default, before the frame hears it.
    const claim = (event: Event) => event.preventDefault();
    inside.addEventListener("keydown", claim);
    fireEvent.keyDown(inside, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    inside.removeEventListener("keydown", claim);
    fireEvent.keyDown(inside, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
