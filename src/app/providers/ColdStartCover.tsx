import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useLocalVault } from "@/entities/vault-session";
import { cn } from "@/shared/lib/cn";
import { usePanelPresence } from "@/shared/lib/render-timing/use-presence";
import { MOTION } from "@/shared/motion/tokens";

import { msUntilCoverGivesWay, msUntilCoverLifts, msUntilWaitShows } from "./cold-start-cover";
import { VaultOpeningStage, vaultOpeningWords } from "./VaultOpeningStage";
import { holdFor } from "@/shared/lib/scheduling/delays";
import { standingModal } from "@/shared/lib/overlays/escape-layers";

/** The wait enters on `map-overlay-in` and the cover leaves on `launch-cover-out`, both within `--motion-base`. */
const MOTION_BASE_MS = MOTION.base.duration * 1000;

/** A stand-in for a screen that has not arrived; the static boot frame's own is not one of them. */
function onlyStandInsOfTheBootFrame(): boolean {
  return [...document.querySelectorAll("[data-route-loading]")].every((element) => element.closest("#boot") !== null);
}

/** Whether a screen, not a stand-in, stands under the cover; read while `watching`. */
function useScreenStands(watching: boolean): boolean {
  const [stands, setStands] = useState(false);
  useEffect(() => {
    if (!watching) return;
    const read = () => setStands(onlyStandInsOfTheBootFrame());
    read();
    const observer = new MutationObserver(read);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-route-loading"] });
    return () => observer.disconnect();
  }, [watching]);
  return stands;
}

/** The arrived screen takes the focus the inert shell could not hold, unless the person already placed it. */
function handFocusToTheScreen(): void {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active !== document.body && active !== document.documentElement) return;
  // A search opened by its key under the cover could not take the focus either, and is what the person writes in.
  const field = standingModal()?.querySelector<HTMLElement>('input:not([type="hidden"], :disabled), textarea:not(:disabled)');
  if (field) return field.focus({ preventScroll: true });
  const main = document.querySelector<HTMLElement>("#main:not([data-route-loading])");
  if (!main) return;
  if (!main.hasAttribute("tabindex")) main.tabIndex = -1;
  main.focus({ preventScroll: true });
}

/**
 * The launch is one surface: it takes over from the boot frame of `index.html` and covers every stand-in
 * the shell draws on its way (the restore, a folder's read, a screen's first render), so the person sees
 * the map's ground (the boot frame's), at most one named wait, then the screen whole. A later folder
 * switch has no cover.
 */
export function ColdStartCover({ pathname }: { pathname: string }) {
  const [launching] = useState(() => typeof document !== "undefined" && document.getElementById("boot") !== null);
  return launching ? <LaunchCover pathname={pathname} /> : null;
}

/** While the cover is up the whole app under it is inert, so it takes no focus and says nothing. */
function useAppInertUnder(up: boolean): void {
  useLayoutEffect(() => {
    const app = document.getElementById("root");
    if (!app) return;
    app.inert = up;
    if (!up) handFocusToTheScreen();
    return () => {
      app.inert = false;
    };
  }, [up]);
}

/**
 * Says whether the launch cover hides everything (`whole`) or is on its way out (`leaving`), so `base-motion.css`
 * keeps what it hides still: motion there only made WebKit keep window-sized layers nobody saw, about 200 MB at
 * the launch's peak.
 */
function useStillUnder(cover: "whole" | "leaving" | null): void {
  useLayoutEffect(() => {
    if (cover === null) return;
    document.documentElement.dataset.launchCover = cover;
    return () => {
      delete document.documentElement.dataset.launchCover;
    };
  }, [cover]);
}

function LaunchCover({ pathname }: { pathname: string }) {
  const vault = useLocalVault("handle", "recentVaults", "restoreAttempted", "status");
  // Why it lifted: a screen stood, or its limit ran out first.
  const [liftedBy, setLiftedBy] = useState<"screen" | "limit" | null>(null);
  const up = liftedBy === null;
  // Whether it opens to the map is settled when the wait is named, so the words never change kind.
  const [wait, setWait] = useState<{ map: boolean; shownAtMs: number } | null>(null);
  const { mounted } = usePanelPresence(up, MOTION_BASE_MS);
  const folderOpening = (vault.status === "opening" || vault.status === "loading") && vault.handle !== null;
  // A folder read part by part draws its map before the restore has finished.
  const screenStands = useScreenStands(up && (vault.restoreAttempted || folderOpening));
  const openingSinceMs = useRef<number | null>(null);
  const { name, map } = vaultOpeningWords(vault, pathname);

  useEffect(() => {
    if (!up || !folderOpening || wait !== null || screenStands) return;
    const now = performance.now();
    openingSinceMs.current ??= now;
    const id = holdFor(() => setWait({ map, shownAtMs: performance.now() }), msUntilWaitShows(now, openingSinceMs.current));
    return () => id();
  }, [up, folderOpening, wait, screenStands, map]);

  const coverSinceMs = useRef<number | null>(null);
  useEffect(() => {
    if (!up) return;
    const now = performance.now();
    coverSinceMs.current ??= now;
    const shownAtMs = wait?.shownAtMs ?? null;
    const id = holdFor(
      () => setLiftedBy(screenStands ? "screen" : "limit"),
      screenStands
        ? msUntilCoverLifts(now, shownAtMs, MOTION_BASE_MS)
        : msUntilCoverGivesWay(now, coverSinceMs.current, shownAtMs, MOTION_BASE_MS),
    );
    return () => id();
  }, [up, screenStands, wait]);

  useAppInertUnder(up);
  useStillUnder(up ? "whole" : mounted ? "leaving" : null);

  if (!mounted) return null;
  // Beside the app's root, not in it, so the cover stays live while everything under it is inert.
  return createPortal(
    <div
      data-testid="cold-start-cover"
      data-cold-start-wait={wait ? "shown" : "none"}
      data-cold-start-lift={liftedBy ?? undefined}
      aria-busy={up}
      inert={!up}
      className={cn("fixed inset-0 z-[var(--z-dialog)] bg-[color:var(--frame-canvas)]", up ? null : "launch-cover-out")}
    >
      {/* The rail's top cell, the window's grip, is under the cover. */}
      <div aria-hidden data-tauri-drag-region="" className="h-[var(--app-title-bar-height)]" />
      {wait ? (
        <div data-launch-wait="">
          <VaultOpeningStage name={name} map={wait.map} delayed={false} />
        </div>
      ) : null}
    </div>,
    document.body,
  );
}
