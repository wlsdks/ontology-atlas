import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { answerEscapeInLayer, useEscapeLayer } from "@/shared/lib/overlays/escape-layers";
import { usePanelPresence } from "@/shared/lib/render-timing/use-presence";
import { AGENT_DOCK_INSET_SURFACE_CLASS, agentDockReflowStyle, Surface } from "@/shared/ui";

import { AcpChatResizeHandle } from "./AcpChatResizeHandle";
import { AcpDockHeader } from "./AcpDockHeader";
import { DOCK_SETTLE_FALLBACK_MS } from "../model/dock-settle";

/**
 * The frame a page docks its conversation in, beside the page from `xl` and over it below. The
 * conversation starts after the frame's width settles, or startup stalls the animation. Closing
 * only hides the frame (inert, zero width); a running turn outlives the page (`AcpChatPanelKeeper`).
 */
export function AgentDockFrame({
  open,
  onClose,
  chatWidth,
  frameTestId,
  surfaceTestId,
  rightDock,
  requestKind,
  eyebrowIcon,
  eyebrowLabel,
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
  eyebrowIcon: ReactNode;
  eyebrowLabel: string;
  /** The conversation, told whether its session may start. */
  children: (sessionEnabled: boolean) => ReactNode;
}) {
  const tChat = useTranslations("acpChat");
  const presence = usePanelPresence(open);
  const [standing, setStanding] = useState(open);
  if (open && !standing) setStanding(true);
  const [settled, setSettled] = useState(false);
  const bornOpenRef = useRef(open);
  useEffect(() => {
    if (!open) bornOpenRef.current = false;
  }, [open]);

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
   * Without a width transition (narrow, born open) the session starts on the next frame; with one,
   * at the transition's end. A window behind another runs neither frames nor transitions in
   * WebKit, so a timer settles the dock either way, or a turn pressed there never starts.
   */
  useEffect(() => {
    if (open && !isBelowDockColumn() && !bornOpenRef.current) {
      const timer = window.setTimeout(() => setSettled(true), DOCK_SETTLE_FALLBACK_MS);
      return () => window.clearTimeout(timer);
    }
    return onNextFrameOrTimer(() => setSettled(open));
  }, [open]);

  /*
   * Below `xl` the dock covers the page, so focus moves into it. Retried each frame for up to a
   * second, since `focus()` is a no-op while the enter keyframes are `visibility: hidden`.
   */
  useEffect(() => {
    if (!open || !settled || !isBelowDockColumn()) return;
    const startedOn = document.activeElement;
    let frameId = 0;
    let tries = 0;
    const attempt = () => {
      const frame = frameRef.current;
      if (!frame || frame.contains(document.activeElement) || document.activeElement !== startedOn) return;
      const target = [
        frame.querySelector<HTMLElement>("[data-acp-composer] textarea:not(:disabled)"),
        frame.querySelector<HTMLElement>('[data-testid="acp-dock-close"]'),
      ].find((htmlElement) => htmlElement && (htmlElement.checkVisibility?.({ visibilityProperty: true }) ?? true));
      target?.focus({ preventScroll: true });
      if ((!target || document.activeElement !== target) && tries++ < 60) {
        frameId = window.requestAnimationFrame(attempt);
      }
    };
    attempt();
    return () => window.cancelAnimationFrame(frameId);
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
      onTransitionEnd={(event) => {
        if (event.target === event.currentTarget && event.propertyName === "width" && open) {
          setSettled(true);
        }
      }}
      style={
        {
          "--agent-dock-chat-width": `${chatWidth.width}px`,
          ...agentDockReflowStyle("width, margin-left"),
        } as CSSProperties
      }
      className={cn(
        /*
         * Sticky at the window's height, or a page-tall frame never shows close button and
         * composer together. Below `xl` an equal negative margin makes it an overlay that grows
         * in from the right.
         */
        "sticky top-0 z-30 min-h-0 shrink-0 self-start overflow-hidden bg-[color:var(--color-canvas)]",
        "h-[calc(100dvh-0.75rem)] lg:h-dvh xl:z-auto",
        open
          ? "-ml-[100%] w-full xl:ml-0 xl:w-[var(--agent-dock-chat-width)]"
          : "pointer-events-none ml-0 w-0 xl:w-0",
      )}
    >
      {standing ? (
        <Surface
          open={standing}
          as="aside"
          motion="overlay"
          data-testid={surfaceTestId}
          data-agent-dock-surface="inset"
          data-agent-request-kind={requestKind}
          className={`${AGENT_DOCK_INSET_SURFACE_CLASS} left-3 flex min-h-0 w-auto shrink-0 flex-col p-4 xl:left-auto xl:w-[calc(var(--agent-dock-chat-width)-var(--chrome-inset))]`}
        >
          <div className="hidden xl:contents">
            <AcpChatResizeHandle
              width={chatWidth.width}
              onWidth={chatWidth.setWidth}
              onCommit={chatWidth.commitWidth}
            />
          </div>
          <div className="flex flex-none items-center gap-1.5 pb-1">
            {eyebrowIcon}
            <span className="min-w-0 truncate font-mono text-caption uppercase tracking-[var(--tracking-caps-16)] text-[color:var(--color-text-quaternary)]">
              {eyebrowLabel}
            </span>
          </div>
          <AcpDockHeader title={tChat("dockTitle")} onClose={onClose} />
          {children(open && settled)}
        </Surface>
      ) : null}
    </div>
  );
}


/** Runs `settle` once, on the next frame or after the fallback, whichever comes first. */
function onNextFrameOrTimer(settle: () => void): () => void {
  let done = false;
  const once = () => {
    if (done) return;
    done = true;
    settle();
  };
  const frame = window.requestAnimationFrame(once);
  const timer = window.setTimeout(once, DOCK_SETTLE_FALLBACK_MS);
  return () => {
    done = true;
    window.cancelAnimationFrame(frame);
    window.clearTimeout(timer);
  };
}

function isBelowDockColumn(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return !window.matchMedia("(min-width: 1280px)").matches;
}
