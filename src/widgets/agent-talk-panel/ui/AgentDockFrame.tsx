import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { answerEscapeInLayer, useEscapeLayer } from "@/shared/lib/overlays/escape-layers";
import { usePanelPresence } from "@/shared/lib/render-timing/use-presence";
import { AGENT_DOCK_INSET_SURFACE_CLASS, Surface } from "@/shared/ui";
import { TalkUnderHead } from "@/shared/ui/agent-dock/talk-head";

import { AgentTalkPanelResizeHandle } from "./AgentTalkPanelResizeHandle";
import { usePageDock } from "../model/app-talk/page-dock";
import { useDockSettled } from "../model/use-dock-settled";

/**
 * The frame a page docks its conversation in, beside the page from `xl` and over it below. The
 * page is laid out for it at once and the dock slides over it, with Moru, as the app's talk does
 * (`use-panel-move.ts`); the conversation starts once it has come in, or startup stalls the movement. Closing
 * only hides the frame (inert, taking no width); a running turn outlives the page (`AgentTalkPanelKeeper`).
 */
export function AgentDockFrame({
  open,
  onClose,
  chatWidth,
  frameTestId,
  surfaceTestId,
  rightDock,
  requestKind,
  about,
  children,
}: {
  open: boolean;
  onClose: () => void;
  chatWidth: {
    width: number;
    setWidth: (width: number) => void;
    commitWidth: (width: number) => void;
  };
  frameTestId: string;
  surfaceTestId: string;
  /** The `data-right-dock` name surfaces measuring against the right wall read. */
  rightDock: string;
  requestKind?: string;
  /** What the talk is about, named in its head. */
  about: string;
  /** The conversation, told whether its session may start. */
  children: (sessionEnabled: boolean) => ReactNode;
}) {
  const tChat = useTranslations("agentTalk");
  const presence = usePanelPresence(open);
  const [standing, setStanding] = useState(open);
  if (open && !standing) setStanding(true);
  const host = usePageDock()?.host ?? null;
  const moverRef = useRef<HTMLDivElement | null>(null);
  const settled = useDockSettled(open, moverRef);

  /*
   * Closing makes the frame inert, which drops focus to `<body>`, so focus returns to the opener,
   * read in a layout effect before any child moves focus into the composer.
   */
  const frameRef = useRef<HTMLDivElement | null>(null);
  // Below `xl` the frame covers the page, so Escape puts it away; beside the page the key is the page's.
  useEscapeLayer({ open, onEscape: () => (isBelowDockColumn() ? onClose() : false), within: [frameRef] });
  const openerRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(open);
  useLayoutEffect(() => {
    if (open && !wasOpenRef.current) {
      const active = document.activeElement;
      openerRef.current =
        active instanceof HTMLElement && active !== document.body && !frameRef.current?.contains(active)
          ? active
          : null;
    }
    if (!open && wasOpenRef.current) {
      const active = document.activeElement;
      const focusWasHere = !active || active === document.body || frameRef.current?.contains(active);
      const opener = openerRef.current;
      openerRef.current = null;
      if (focusWasHere && opener?.isConnected) opener.focus();
    }
    wasOpenRef.current = open;
  }, [open]);

  /*
   * Below `xl` the dock covers the page, so focus moves into it: once it settles, or once its enter
   * animation ends, since `focus()` is a no-op while the enter keyframes are `visibility: hidden`.
   * Focus the person moved elsewhere in the meantime stays where they put it.
   */
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame || !open || !settled || !isBelowDockColumn()) return;
    const startedOn = document.activeElement;
    const focusInto = () => {
      if (frame.contains(document.activeElement) || document.activeElement !== startedOn) return;
      const target = [
        frame.querySelector<HTMLElement>("[data-message-box] textarea:not(:disabled)"),
        frame.querySelector<HTMLElement>('[data-testid="talk-dock-close"]'),
      ].find((htmlElement) => htmlElement && (htmlElement.checkVisibility?.({ visibilityProperty: true }) ?? true));
      target?.focus({ preventScroll: true });
    };
    focusInto();
    frame.addEventListener("animationend", focusInto);
    return () => frame.removeEventListener("animationend", focusInto);
  }, [open, settled]);

  return (
    <div
      ref={frameRef}
      data-testid={frameTestId}
      data-right-dock={open || presence.mounted ? rightDock : undefined}
      data-dock-state={open ? "open" : standing ? "put-away" : "empty"}
      inert={!open}
      aria-hidden={!open || undefined}
      onKeyDown={answerEscapeInLayer}
      style={{ "--agent-dock-chat-width": `${chatWidth.width}px` } as CSSProperties}
      className={cn(
        /*
         * Sticky at the height over the bar at the window's foot, or a page-tall frame never shows close button and
         * composer together. An equal negative margin lays it over the page: below `xl` always, from
         * there on while it is closed, so that it slides out over the page.
         */
        "sticky top-0 z-20 min-h-0 shrink-0 self-start overflow-hidden",
        "h-[calc(100dvh-0.75rem-var(--app-status-bar-height,0px))] lg:h-[calc(100dvh-var(--page-sheet-gap)-var(--app-status-bar-height,0px))]",
        "-ml-[100%] w-full xl:w-[calc(var(--agent-dock-chat-width)-var(--page-sheet-gap))]",
        // Beside the sheet the frame draws the sheet's corners past its own left edge.
        open ? "xl:ml-0 xl:overflow-visible" : "pointer-events-none xl:-ml-[calc(var(--agent-dock-chat-width)-var(--page-sheet-gap))]",
      )}
    >
      <div ref={moverRef} data-page-dock="" className={cn("absolute inset-0 bg-[color:var(--color-canvas)] xl:beside-sheet", !open && "invisible")}>
      {standing ? (
        <Surface
          open={standing}
          as="aside"
          motion="overlay"
          data-testid={surfaceTestId}
          data-agent-dock-surface="inset"
          data-agent-request-kind={requestKind}
          className={`${AGENT_DOCK_INSET_SURFACE_CLASS} left-3 flex min-h-0 w-auto shrink-0 flex-col gap-3 p-[var(--card-pad)] xl:right-[calc(0.75rem-var(--page-sheet-gap))] xl:bottom-[calc(0.75rem-var(--page-sheet-gap))] xl:left-auto xl:w-[calc(var(--agent-dock-chat-width)-var(--chrome-inset))]`}
        >
          <div className="hidden xl:contents">
            <AgentTalkPanelResizeHandle
              width={chatWidth.width}
              onWidth={chatWidth.setWidth}
              onCommit={chatWidth.commitWidth}
            />
          </div>
          <TalkUnderHead title={tChat("dockTitle")} name={about} isMoruHere={host !== null} closeLabel={host?.foldLabel ?? tChat("close")} onClose={host?.onFold ?? onClose} closeTestId="talk-dock-close">
            {children(open && settled)}
          </TalkUnderHead>
        </Surface>
      ) : null}
      </div>
    </div>
  );
}


function isBelowDockColumn(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return !window.matchMedia("(min-width: 1280px)").matches;
}
