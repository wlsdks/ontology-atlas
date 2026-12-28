import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { cn } from '@/shared/lib/cn';
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';
import { stripLocalePrefix } from '@/shared/lib/navigation/nav-destination';
import { settleRouteCrossfade } from "@/shared/lib/navigation/route-crossfade";
import { useCommittedAddress } from "@/shared/lib/navigation/use-committed-address";
import { installExternalLinkOpener } from "@/shared/lib/desktop-shell/tauri-external-link";
import { applyGuideOverride } from "@/shared/lib/preferences/first-run-seen";
import { clearRetiredPreferenceKeys } from "@/shared/lib/preferences/retired-preference-keys";
import { RouteFocusManager } from "@/shared/ui/routing/route-focus-manager";
import { installStandInFocusHandoff } from "@/shared/ui/routing/stand-in-focus-handoff";

installStandInFocusHandoff();

/**
 * The frame owns viewport height: an `h-dvh overflow-clip` column where only the body slot
 * scrolls. A page root fills the slot with `h-full` / `min-h-full`; `h-screen` or `min-h-screen`
 * pushes whatever the shell puts below the body off screen.
 */
export function ShellFrame({
  rail,
  beside,
  overlay,
  footer,
  busy = false,
  placeKey = null,
  isMap = false,
  isSheet = false,
  children,
}: {
  rail?: ReactNode;
  /** Stands over the pane's right end, outside the screen in it. */
  beside?: ReactNode;
  overlay?: ReactNode;
  footer?: ReactNode;
  /** A map navigation is pending: the departing pane takes no input and is hidden from readers. */
  busy?: boolean;
  /** Names the screen in the pane, so a person who comes back to it finds it where they left it. */
  placeKey?: string | null;
  /** The map keeps the whole width under what stands beside it, and places its own cards by the window. */
  isMap?: boolean;
  /** The page lies on the window as a rounded sheet (`app/styles/grounds.css`); the website's fills it. */
  isSheet?: boolean;
  children: ReactNode;
}) {
  const slotScroll = useKeptScroll(placeKey);
  return (
    <>
      <RouteFocusManager />
      <RouteCrossfadeSettle />
      {/* `relative` makes the frame the containing block for `absolute` descendants such as
          `sr-only`; otherwise they position against the viewport and extend the document scroll
          range (gate: document-scroll-lock.spec.ts). */}
      {/* `group/shell`: the rail's title cell draws its hairline only beside a page's title bar. */}
      {/* `overflow-clip`, not `hidden`: a focus in the talk while it still slides in would scroll the whole window sideways. */}
      <div className="group/shell relative flex h-dvh w-full flex-col overflow-clip">
        <div className="flex min-h-0 flex-1">
          {rail}
          {/* The body slot is a scroll container and must not shrink its child: a page root's
              `min-h-full` overrides the flex item's automatic minimum, so without `shrink-0` the
              page box shrinks to the viewport and its bottom padding leaves no gap at the end of
              the scroll. Declared once here so no page has to remember it. */}
          {/* The test id names this slot because `.overflow-y-auto` also matches the rail's `<nav>`. */}
          {/*
            The route crossfade fades the frame around the pane (`app/styles/base-motion.css`), so it
            is a stacking context only while a crossfade runs. The rail is outside it and keeps
            taking presses.
          */}
          {/* What stands beside the pane takes its room from the page (`PAGE_RIGHT_ROOM_VAR`), and the page asks its own width. */}
          <div
            data-app-shell-pane-frame=""
            data-page-sheet={isSheet ? "" : undefined}
            className={cn(
              "flex min-h-0 min-w-0 flex-1 flex-col",
              !isMap && "mr-[var(--app-page-right-room,0px)]",
              isSheet && "relative mb-[var(--page-sheet-gap)] overflow-clip rounded-page",
              isSheet && (isMap ? "mr-[var(--page-sheet-gap)]" : "mr-[max(var(--page-sheet-gap),var(--app-page-right-room,0px))]"),
            )}
          >
            <div
              ref={slotScroll}
              data-testid="app-shell-body-slot"
              data-app-shell-pane=""
              inert={busy}
              aria-busy={busy}
              aria-hidden={busy ? true : undefined}
              className={cn("flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto [&>*]:shrink-0", !isMap && "@container/page")}
            >
              {children}
            </div>
          </div>
          {/* The frame right of the sheet: its top moves the window as the title bar beside it does, and a toast centres left of it. */}
          {isSheet ? <div data-toast-wall="right" data-tauri-drag-region="" className="absolute right-0 top-0 h-[var(--app-title-bar-height)] w-[var(--page-sheet-gap)]" /> : null}
          {beside}
          {overlay}
        </div>
        {footer}
      </div>
    </>
  );
}

/** Starts the fade in after the new route commits and before it paints (`shared/lib/navigation/route-crossfade.ts`). */
function RouteCrossfadeSettle() {
  const pathname = stripLocalePrefix(useCommittedAddress().pathname);
  useLayoutEffect(() => {
    settleRouteCrossfade(pathname);
  }, [pathname]);
  return null;
}

export function useShellSetup(): void {
  useGuideOverride();
  useEffect(() => clearRetiredPreferenceKeys(), []);
  /*
   * A Tauri WebView does not open `target="_blank"`, so outbound links are intercepted once
   * here rather than per link, which covers links added later. It does not attach on the web.
   */
  useEffect(() => installExternalLinkOpener(), []);
}

/**
 * Applies `?guides=off|reset` before children render, for audit sessions.
 *
 * A state initializer, not an effect: guide surfaces read localStorage in their own
 * initializers, and a parent effect runs after them, so the guide would flash for one frame.
 * The write is idempotent, so a StrictMode double render is harmless.
 */
function useGuideOverride(): void {
  const { searchString } = useCommittedAddress();
  useState(() => applyGuideOverride(searchString));
}
