import { useEffect, useSyncExternalStore } from "react";
import { useLocalVaultActions, useLocalVaultState } from "@/entities/vault-session";
import { RouteLoadingFallback } from "@/shared/ui/fallbacks/route-loading-fallback";
import { isDesktopShell } from "@/shared/lib/desktop-shell/desktop-shell";
import type { HomeSearch } from "@/shared/lib/navigation/screen-searches";
import { getTauriVaultRootPath } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";
import { requestRootWorkbench, useRootWorkbenchViews } from "../model/root-workbench";
import { useLastPlaceArrival } from "../model/use-last-place-arrival";

/**
 * The installed app's `/`: the map when a folder is open, the first-run screen when none is. A plain
 * browser never mounts it (the boot script sends that visitor to `/download` from the
 * document head), so nothing here offers a download. The map and first-run are fetched once a folder is on its
 * way (`root-workbench.ts`); until they arrive the neutral frame stays up, and the shell keeps its
 * rail hidden on the same signal.
 */
export function RootEntryPage({ search }: { search: HomeSearch }) {
  const vault = useLocalVaultState("awaitingVaultChoice", "example", "handle", "manifest", "partialTotal", "restoreAttempted", "shownHandle", "status");
  const { openExample } = useLocalVaultActions();
  const views = useRootWorkbenchViews();
  const clientReady = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
  const desktop = clientReady && isDesktopShell();
  const vaultOpen = Boolean(vault.manifest || vault.partialTotal);
  const workbenchLikely =
    desktop ||
    vaultOpen ||
    vault.awaitingVaultChoice ||
    vault.handle !== null ||
    vault.status === "opening" ||
    vault.status === "loading";
  useEffect(() => {
    if (workbenchLikely) requestRootWorkbench();
  }, [workbenchLikely]);
  // The person's own folder whose contents are on screen, whose last place may reopen; never the
  // example, and never a folder still being read while another one's contents are drawn.
  const placeRoot = desktop && vaultOpen && !vault.example && vault.shownHandle ? getTauriVaultRootPath(vault.shownHandle) ?? null : null;
  const placeSettled = useLastPlaceArrival(placeRoot);

  // Not yet known whether this is the installed app.
  if (!clientReady) return <NeutralFrame />;
  if (vaultOpen) {
    // The map waits for its last place, so its first frame is the stored one, never the overview first.
    if (views && placeSettled) return <views.HomePage search={search} />;
    if (desktop) return <NeutralFrame />;
    // The shell already shows the rail, so a bare frame would flash beside it.
    return <RouteLoadingFallback />;
  } else if (desktop || vault.awaitingVaultChoice) {
    // A neutral frame until the restore is attempted, or FirstRun flashes.
    return vault.restoreAttempted && views ? <views.FirstRunPage onOpenExample={openExample} /> : <NeutralFrame />;
  }
  return <NeutralFrame />;
}

/**
 * The frame `/` holds while it cannot yet say which screen comes: bare canvas, since words now would
 * name the folder or the map before the restore knows either. A stand-in (`data-route-loading`), so
 * focus and the launch cover wait for the screen that replaces it.
 */
function NeutralFrame() {
  return (
    <main
      id="main"
      tabIndex={-1}
      aria-busy="true"
      data-route-loading="true"
      data-testid="root-entry-neutral-frame"
      className="min-h-full flex-1 bg-[color:var(--color-canvas)]"
    />
  );
}
