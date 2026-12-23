import { startTransition, useEffect, useRef, useState } from "react";
import { useTranslations } from "use-intl";
import { FilePlus2, Library } from "lucide-react";

import type { PageWriteRequest, PageWriteVerdict } from "@/features/library";
import { DESTINATION_ADDRESS } from "@/shared/config/destinations";
import { useEscapeLayer } from "@/shared/lib/overlays/escape-layers";
import { cn } from "@/shared/lib/cn";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { usePanelPresence } from "@/shared/lib/render-timing/use-presence";
import { deadline } from "@/shared/lib/scheduling/delays";
import { yieldToFrame } from "@/shared/lib/scheduling/yield-to-frame";
import { AGENT_DOCK_INSET_SURFACE_CLASS, agentDockReflowStyle, Chip, Surface, Tooltip } from "@/shared/ui";
import { AcpChatPanel, AcpChatResizeHandle, AcpDockHeader, CHAT_OPENED_WIKI, DOCK_SETTLE_FALLBACK_MS, useLeaving, useReplacedRequest } from "@/widgets/acp-chat-panel";

import { LIBRARY_HANDOFF_APPENDIX } from "../../lib/agent/library-handoff";
import type { LibraryRequestHost } from "../../lib/agent/use-leave-library-request";
import { libraryConversationKey } from "../../lib/turns/conversation-key";
import type { ComponentProps } from "react";
import type { LibraryAgentOpeningRequest } from "../../model/turns/library-turn-requests";

export type { LibraryAgentOpeningRequest };

type AcpChatPanelProps = ComponentProps<typeof AcpChatPanel>;

/** Where focus goes back to when the opener itself is gone: the Library's own conversation door. */
const LIBRARY_CONVERSATION_DOOR = '[data-testid="library-open-conversation"]';

/** From `xl` the dock is a column beside the reader; narrower, it covers it. */
const isDockColumn = () => typeof window.matchMedia !== "function" || window.matchMedia("(min-width: 1280px)").matches;

export interface LibraryAgentRuntime {
  id: string;
  label: string;
}

export function LibraryAgentDock({
  open,
  worksShut = false,
  runtime,
  runtimes,
  onRuntimeChange,
  vaultRoot,
  mcpServers,
  openingRequest,
  answerFold,
  knownSlugs,
  onClose,
  requestHost,
  judgeWrite,
  autoDecide,
  onTurnStarted,
  onTurnActivityChange,
  onTurnToolActivityChange,
  onTerminalToolObservation,
  onTurnStopChange,
  onTurnWorkChange,
  turnReadOnly,
  turnOutlivesScreen,
  onFileAnswer = null,
  filingAnswer = false,
  fileAnswerNote = null,
  noticeActions = null,
  chatWidth,
  indexBeside = false,
}: {
  open: boolean;
  /** A request the page itself follows runs here with the dock shut: the conversation stands and its agent starts. */
  worksShut?: boolean;
  runtime: LibraryAgentRuntime;
  runtimes: readonly LibraryAgentRuntime[];
  onRuntimeChange: (runtimeId: string) => void;
  vaultRoot: string;
  mcpServers: unknown[];
  openingRequest: LibraryAgentOpeningRequest | null;
  /** The app-authored turn whose answer belongs on a page; see `AcpChatPanel`'s `answerFold`. */
  answerFold?: { request: string; line: string; doorLabel: string; onOpen: () => void } | null;
  knownSlugs: ReadonlySet<string>;
  onClose: () => void;
  /** What becomes of a request the agent has not taken; see `useLeaveLibraryRequest`. */
  requestHost?: LibraryRequestHost;
  /** Judges a wiki page write before the permission card asks; see `judgePageWrite`. */
  judgeWrite?: (request: PageWriteRequest) => PageWriteVerdict | null;
  /** Allows a wiki page write that fits without a card; see `LibraryPage`. */
  autoDecide?: AcpChatPanelProps["autoDecide"];
  /** Sees each turn start and hands back what to do when it ends; the wiki log hangs here. */
  onTurnStarted?: AcpChatPanelProps["onTurnStarted"];
  /** Files the last answer as a wiki page; null while there is no answer to file. */
  onFileAnswer?: (() => void) | null;
  /** Keeps the offer visible while its create-only write is pending. */
  filingAnswer?: boolean;
  /** Why the last press on the save chip filed nothing, kept under the chip until the next answer. */
  fileAnswerNote?: string | null;
  /** The doors an `auto-allowed` notice carries; see `AcpChatPanelProps.noticeActions`. */
  noticeActions?: AcpChatPanelProps["noticeActions"];
  /**
   * One turn's observable step and target, or `null` between turns; the page draws the resting state
   * from it while the dock is shut.
   */
  onTurnActivityChange?: AcpChatPanelProps["onTurnActivityChange"];
  /** Active structured ACP tool input for the graph activity bridge. */
  onTurnToolActivityChange?: AcpChatPanelProps["onTurnToolActivityChange"];
  /** Terminal ACP tool rows forwarded as they arrive, before a later turn cancellation can hide them. */
  onTerminalToolObservation?: AcpChatPanelProps["onTerminalToolObservation"];
  onTurnStopChange?: AcpChatPanelProps["onTurnStopChange"];
  onTurnWorkChange?: AcpChatPanelProps["onTurnWorkChange"];
  turnReadOnly?: AcpChatPanelProps["turnReadOnly"];
  turnOutlivesScreen?: AcpChatPanelProps["turnOutlivesScreen"];
  /**
   * The page owns the width: `useChatWidth` keeps the in-flight drag locally, so a second copy lags.
   * The page publishes it as `--app-right-dock-width`.
   */
  chatWidth: {
    width: number;
    setWidth: (width: number) => void;
    commitWidth: (width: number) => void;
  };
  /**
   * Whether the index column is drawn beside the reader. Between `lg` and `xl` the dock is an overlay
   * and starts at the index's right edge instead of covering it.
   */
  indexBeside?: boolean;
}) {
  const tChat = useTranslations("acpChat");
  const tLibrary = useTranslations("library");
  /*
   * Only the right-hand wall reads this gate: `--app-right-dock-width` is dropped the moment the dock
   * shuts, and surfaces measuring against it must not jump in while the frame is still leaving.
   */
  const presence = usePanelPresence(open);
  /*
   * Has this conversation stood up, apart from whether it is visible. Once true it stays true, and keeps
   * `Surface` mounted through a close: deriving it from `open` would unmount the panel, stop its ACP
   * session and kill the turn a person left running.
   */
  const wanted = open || worksShut;
  const [standing, setStanding] = useState(wanted);
  /*
   * Adjusted during render: in an effect it would be one frame late, the first frame of the opening, so
   * the panel would mount after the width had begun moving. The condition keeps it from looping.
   */
  if (wanted && !standing) setStanding(true);
  /*
   * The conversation's first mount is the opening's heaviest work, so a dock that opens draws its frame
   * and surface on time and mounts the panel after the browser's next turn, as a transition that yields
   * to input; a dock born open has no entrance to protect.
   */
  const [panelMounted, setPanelMounted] = useState(open);
  useEffect(() => {
    if (!standing || panelMounted) return;
    let live = true;
    void yieldToFrame().then(() => {
      if (live) startTransition(() => setPanelMounted(true));
    });
    return () => {
      live = false;
    };
  }, [panelMounted, standing]);
  /* The session starts once the dock has its width, however it opened, not only for a door's request. */
  const [settled, setSettled] = useState(false);
  /*
   * Born wide: a dock mounted already open has no width transition to wait for. After it closes, the
   * next opening is a real transition and owns the handoff.
   */
  const bornOpenRef = useRef(open);
  useEffect(() => {
    if (!open) bornOpenRef.current = false;
  }, [open]);

  // The flag falls with the dock, so the next opening waits for its own width.
  if (!open && settled) setSettled(false);
  useEffect(() => {
    if (!open) return;
    const wide =
      typeof window === "undefined" || typeof window.matchMedia !== "function"
        ? true
        : window.matchMedia("(min-width: 1280px)").matches;
    // Wide and not born open: the width transition's end is the handoff (below); the deadline stands
    // in when no transition runs (reduced motion, the launch cover holding the app still).
    if (wide && !bornOpenRef.current) return deadline(() => setSettled(true), DOCK_SETTLE_FALLBACK_MS);
    // No width moves: the session starts once the browser has drawn the opened dock.
    let live = true;
    void yieldToFrame().then(() => {
      if (live) setSettled(true);
    });
    return () => {
      live = false;
    };
  }, [open]);

  /*
   * Focus moves into the dock on open and back to the opener (or the reader) on close. Keyed on a
   * transition ref so StrictMode's double effect cannot cancel the one focus move.
   */
  const frameRef = useRef<HTMLDivElement | null>(null);
  const surfaceRef = useRef<HTMLElement | null>(null);
  const openerRef = useRef<{ node: HTMLElement | null; testId: string | null }>({ node: null, testId: null });
  /* Starts shut: the page mounts this dock when it is first opened, so a dock born open
     is an opening like any other and owes the same focus move. */
  const wasOpenRef = useRef(false);
  useEffect(() => {
    if (open === wasOpenRef.current) return;
    wasOpenRef.current = open;
    if (open) {
      const active = document.activeElement;
      const node = active instanceof HTMLElement && active !== document.body && !frameRef.current?.contains(active) ? active : null;
      openerRef.current = { node, testId: node?.getAttribute("data-testid") ?? null };
      /* `Surface` mounts its node after `open`, and the conversation its composer after the dock, so
         the move waits for them as the dock's DOM changes. It is abandoned once the dock is shut
         again or the person presses a key or the pointer. */
      const land = () => {
        if (!wasOpenRef.current) return true;
        const surface = surfaceRef.current;
        if (!surface) return false;
        /* The composer when it takes text; the dock itself otherwise — a composer that
           cannot take focus yet (disabled, or not laid out) leaves focus where it was. */
        const composer = surface.querySelector<HTMLTextAreaElement>("textarea:not([disabled])");
        composer?.focus({ preventScroll: true });
        if (!surface.contains(document.activeElement)) surface.focus({ preventScroll: true });
        /* The dock holds focus until its composer exists; a focus the person has since moved
           inside the dock is left alone. */
        const waitsForComposer = composer === null && document.activeElement === surface;
        return surface.contains(document.activeElement) && !waitsForComposer;
      };
      const frame = frameRef.current;
      if (land() || !frame) return;
      const observer = new MutationObserver(() => {
        if (land()) stop();
      });
      function stop() {
        observer.disconnect();
        window.removeEventListener("keydown", stop, true);
        window.removeEventListener("pointerdown", stop, true);
      }
      observer.observe(frame, { subtree: true, childList: true, attributes: true, attributeFilter: ["disabled", "inert", "hidden"] });
      window.addEventListener("keydown", stop, true);
      window.addEventListener("pointerdown", stop, true);
      return;
    }
    /* Only when the close left the keyboard nowhere — inside the now-inert dock or on
       `body`. A close caused by a press elsewhere keeps focus where that press put it. */
    const active = document.activeElement;
    if (active && active !== document.body && !frameRef.current?.contains(active)) return;
    const { node, testId } = openerRef.current;
    const visible = (candidate: Element | null): candidate is HTMLElement =>
      candidate instanceof HTMLElement && candidate.isConnected && candidate.getClientRects().length > 0;
    const again = testId ? document.querySelector(`[data-testid="${CSS.escape(testId)}"]`) : null;
    const door = document.querySelector(LIBRARY_CONVERSATION_DOOR);
    const target = visible(node) ? node : visible(again) ? again : visible(door) ? door : document.querySelector<HTMLElement>('[data-testid="library-reader"]');
    target?.focus({ preventScroll: true });
  }, [open]);

  /*
   * Focus that entered the dock does not fall out: the composer can be disabled a moment after taking
   * focus, which drops it to `body`, so while open a focus that left for nowhere lands on the dock.
   * Tab past the dock's last control also leaves `body` focused, but the page has lost focus then;
   * pulling it back would hold the keyboard in the dock.
   */
  useEffect(() => {
    if (!open) return;
    const onFocusOut = (event: FocusEvent) => {
      const surface = surfaceRef.current;
      if (!surface || event.relatedTarget || !surface.contains(event.target as Node)) return;
      /* While `focusout` runs, a focus dropped to nowhere already reads as `body`; a window losing
         focus keeps its element active and reports no focus, so it is left alone. */
      const active = document.activeElement;
      if (document.hasFocus() && (active === null || active === document.body)) {
        surface.focus({ preventScroll: true });
      }
    };
    document.addEventListener("focusout", onFocusOut, true);
    return () => document.removeEventListener("focusout", onFocusOut, true);
  }, [open]);

  /* Below `xl` a source or page opened from the conversation would open behind it, so the dock steps aside. */
  useEffect(() => {
    const frame = frameRef.current;
    if (!open || !frame) return;
    const stepAside = () => {
      if (!isDockColumn()) onClose();
    };
    frame.addEventListener(CHAT_OPENED_WIKI, stepAside);
    return () => frame.removeEventListener(CHAT_OPENED_WIKI, stepAside);
  }, [onClose, open]);

  /*
   * Below `xl` the dock covers the reader, so Escape anywhere puts it away. At `xl` it is a column:
   * Escape inside it puts it away, and elsewhere the key is the reader's. A composer holding a
   * sentence answers first, so an unsent draft is never taken.
   */
  useEscapeLayer({
    open,
    onEscape: (event) => {
      if (isDockColumn() && !(event.target instanceof Node && frameRef.current?.contains(event.target))) return false;
      onClose();
      return true;
    },
    within: [frameRef],
  });

  const keepKey = libraryConversationKey(vaultRoot, runtime.id);
  const conversation: AcpChatPanelProps = {
    parksTurns: "chosen",
    runtimeId: runtime.id,
    runtimeLabel: runtime.label,
    runtimes,
    onRuntimeChange,
    vaultRoot,
    askDoor: DESTINATION_ADDRESS.library,
    mcpServers,
    sessionEnabled: worksShut || (open && settled),
    resumeLatest: true,
    putAway: !open,
    openingRequest,
    answerFold: answerFold ?? null,
    judgeWrite,
    autoDecide,
    onTurnStarted,
    onTurnActivityChange,
    onTurnToolActivityChange,
    onTerminalToolObservation,
    onTurnStopChange,
    onTurnWorkChange,
    turnReadOnly,
    turnOutlivesScreen,
    knownSlugs,
    noticeActions,
    systemPromptAppendix: LIBRARY_HANDOFF_APPENDIX,
  };
  useLeaving(vaultRoot, () => requestHost?.leave({ keepKey, props: conversation, request: openingRequest }));
  useReplacedRequest({
    vaultRoot,
    keepKey,
    request: openingRequest,
    nameOf: (request) => requestHost?.nameOf(request),
    giveBack: (...replaced) => requestHost?.giveReplacedBack(...replaced),
  });

  return (
    <div
      ref={frameRef}
      data-testid="library-agent-dock-frame"
      data-right-dock={open || presence.mounted ? "library-agent" : undefined}
      data-dock-state={open ? "open" : standing ? "put-away" : "empty"}
      /*
       * A shut frame is out of reach, not merely out of sight: `overflow-hidden` hides the panel's composer
       * and buttons but leaves them tabbable, and `inert` also blurs a composer someone was typing in.
       */
      inert={!open}
      aria-hidden={!open || undefined}
      onTransitionEnd={(event) => {
        if (event.target === event.currentTarget && event.propertyName === "width" && open) {
          setSettled(true);
        }
      }}
      style={
        {
          "--library-agent-chat-width": `${chatWidth.width}px`,
          ...agentDockReflowStyle("width"),
        } as React.CSSProperties
      }
      className={cn(
        "absolute right-0 top-0 z-30 min-h-0 overflow-hidden bg-[color:var(--color-canvas)]",
        "bottom-0",
        "xl:relative xl:inset-auto xl:z-auto xl:shrink-0",
        open
          ? cn("w-full xl:w-[var(--library-agent-chat-width)]", indexBeside && "w-[calc(100%-var(--docs-list-width))]")
          : "pointer-events-none w-0 xl:w-0",
      )}
    >
      {standing ? (
        <Surface
          /*
           * Open for as long as the conversation stands, so the panel — and the ACP session
           * inside it — survives the close. The frame above owns the movement and the reach.
           */
          open={standing}
          as="aside"
          ref={surfaceRef}
          tabIndex={-1}
          aria-label={tChat("dockTitle")}
          motion="overlay"
          data-testid="library-agent-dock"
          data-agent-dock-surface="inset"
          data-agent-request-kind={openingRequest?.kind}
          className={`${AGENT_DOCK_INSET_SURFACE_CLASS} left-3 flex min-h-0 w-auto shrink-0 flex-col p-4 focus-visible:outline-none xl:left-auto xl:w-[calc(var(--library-agent-chat-width)-var(--chrome-inset))]`}
        >
          <div className="hidden xl:contents">
            <AcpChatResizeHandle
              width={chatWidth.width}
              onWidth={chatWidth.setWidth}
              onCommit={chatWidth.commitWidth}
            />
          </div>
          <div className="flex flex-none items-center gap-1.5 pb-1">
            <Library
              size={ICON_SIZE.sm}
              aria-hidden
              className="flex-none text-[color:var(--color-text-quaternary)]"
            />
            <span className="min-w-0 truncate font-mono text-caption uppercase tracking-[var(--tracking-caps-16)] text-[color:var(--color-text-quaternary)]">
              {tLibrary("title")}
            </span>
          </div>
          <AcpDockHeader title={tChat("dockTitle")} onClose={onClose} />
          {panelMounted ? <AcpChatPanel
            key={runtime.id}
            keepKey={keepKey}
            {...conversation}
            beforeComposer={
              onFileAnswer ? (
                // The save offer stands under the answer it files, not in the index column.
                <div className="flex flex-col items-start gap-1.5">
                  <Tooltip content={tLibrary("wiki.fileAnswerTooltip")}>
                    <Chip
                      data-testid="library-file-answer"
                      onClick={onFileAnswer}
                      disabled={filingAnswer}
                      aria-busy={filingAnswer || undefined}
                      tone="secondary"
                      hoverInk="strong"
                      aria-label={tLibrary("wiki.fileAnswerTooltip")}
                    >
                      <FilePlus2 size={ICON_SIZE.sm} aria-hidden />
                      <span>{tLibrary(filingAnswer ? "localCompile.applying" : "wiki.fileAnswer")}</span>
                    </Chip>
                  </Tooltip>
                  {fileAnswerNote ? (
                    <p
                      data-testid="library-file-answer-note"
                      role="status"
                      className="text-label leading-body text-[color:var(--color-text-tertiary)] [word-break:keep-all]"
                    >
                      {fileAnswerNote}
                    </p>
                  ) : null}
                </div>
              ) : null
            }
          /> : null}
        </Surface>
      ) : null}
    </div>
  );
}
