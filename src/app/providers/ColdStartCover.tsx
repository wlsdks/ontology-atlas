import { useEffect, useState } from "react";

import { useLocalVault } from "@/entities/vault-session";
import { cn } from "@/shared/lib/cn";
import { usePanelPresence } from "@/shared/lib/render-timing/use-presence";
import { MOTION } from "@/shared/motion/tokens";

import { msUntilCoverLifts, msUntilWaitShows } from "./cold-start-cover";
import { VaultOpeningStage, vaultOpeningWords } from "./VaultOpeningStage";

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

/**
 * The launch is one surface: it takes over from the boot frame of `index.html` and covers every stand-in
 * the shell draws on its way (the restore, a folder's read, a screen's first render), so the person sees
 * the canvas, at most one named wait, then the screen whole. A later folder switch has no cover.
 */
export function ColdStartCover({ pathname }: { pathname: string }) {
  const [launching] = useState(() => typeof document !== "undefined" && document.getElementById("boot") !== null);
  return launching ? <LaunchCover pathname={pathname} /> : null;
}

function LaunchCover({ pathname }: { pathname: string }) {
  const vault = useLocalVault("handle", "recentVaults", "restoreAttempted", "status");
  const [up, setUp] = useState(true);
  // Whether it opens to the map is settled when the wait is named, so the words never change kind.
  const [wait, setWait] = useState<{ map: boolean; shownAtMs: number } | null>(null);
  const { mounted } = usePanelPresence(up, MOTION_BASE_MS);
  const screenStands = useScreenStands(up && vault.restoreAttempted);
  const folderOpening = (vault.status === "opening" || vault.status === "loading") && vault.handle !== null;
  const { name, map } = vaultOpeningWords(vault, pathname);

  useEffect(() => {
    if (!up || !folderOpening || wait !== null || screenStands) return;
    const id = window.setTimeout(() => setWait({ map, shownAtMs: performance.now() }), msUntilWaitShows(performance.now()));
    return () => window.clearTimeout(id);
  }, [up, folderOpening, wait, screenStands, map]);

  useEffect(() => {
    if (!up || !vault.restoreAttempted || !screenStands) return;
    const id = window.setTimeout(() => setUp(false), msUntilCoverLifts(performance.now(), wait?.shownAtMs ?? null, MOTION_BASE_MS));
    return () => window.clearTimeout(id);
  }, [up, vault.restoreAttempted, screenStands, wait]);

  if (!mounted) return null;
  return (
    <div
      data-testid="cold-start-cover"
      data-cold-start-wait={wait ? "shown" : "none"}
      aria-busy={up}
      inert={!up}
      className={cn("fixed inset-0 z-[var(--z-dialog)] bg-[color:var(--color-canvas)]", up ? null : "launch-cover-out")}
    >
      {/* The rail's top cell, the window's grip, is under the cover. */}
      <div aria-hidden data-tauri-drag-region="" className="h-[var(--app-title-bar-height)]" />
      {wait ? (
        <div data-launch-wait="">
          <VaultOpeningStage name={name} map={wait.map} delayed={false} />
        </div>
      ) : null}
    </div>
  );
}
