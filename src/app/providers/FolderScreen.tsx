import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useTranslations } from "use-intl";

import { useLocalVaultState } from "@/entities/vault-session";
import {
  DESTINATION_ADDRESS,
  EXAMPLE_RAIL_DESTINATIONS,
  railDestinationsForVaultShape,
  type DestinationId,
} from "@/shared/config/destinations";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { rememberEnteredFolder } from "@/shared/lib/navigation/entered-folder";
import { landingOfFolder } from "@/shared/lib/navigation/folder-landing";
import { isAllProjectsRoute, isMapCanvasRoute, keepsRoute, stripLocalePrefix } from "@/shared/lib/navigation/nav-destination";
import { contentsOfFolder } from "@/shared/lib/vault-folder/folder-contents";
import { getTauriVaultRootPath } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";
import { useToast } from "@/shared/ui";
import { resolveActiveNavRailItem } from "@/widgets/app-nav-rail";

/**
 * Keeps a folder change from leaving the person on a screen the new folder's rail does not draw: it
 * opens that folder's first screen (`landingOfFolder`) and a notice names it, but for a folder made just now. A screen the new
 * rail draws stays, and so does one opened by a key, a link or a run's door while the folder was
 * already open. The folder is remembered per history entry, so Back to a screen of the last folder
 * is a folder change too.
 */
export function FolderScreen({ pathname, busy, children }: { pathname: string; busy: ReadonlySet<DestinationId> | undefined; children: ReactNode }) {
  const t = useTranslations("navRail");
  const toast = useToast();
  const navigate = useNavigate({ from: "/$locale" });
  // Read per render, unmemoized: a memo keyed on the manifest would keep a switched-away folder alive.
  const vault = useLocalVaultState("example", "handle", "isNewlyMade", "manifest", "status");
  const folder = vault.status === "loaded" && vault.handle && vault.manifest ? getTauriVaultRootPath(vault.handle) ?? vault.handle.name : null;
  const shape = folder !== null && vault.manifest ? contentsOfFolder(vault.manifest).shape : null;
  const tile = resolveActiveNavRailItem(stripLocalePrefix(pathname));
  const rail = vault.example ? EXAMPLE_RAIL_DESTINATIONS : railDestinationsForVaultShape(shape, busy);
  const drawn = tile === null || rail.has(tile) || isAllProjectsRoute(pathname);

  // The history names the next screen before it is on show; only the entry of the screen on show counts.
  const entry = useRouterState({
    select: (state) => (keepsRoute(state.location.pathname, pathname) ? state.location.state.__TSR_key ?? null : null),
  });
  const [openedIn, setOpenedIn] = useArrivalMemory<string | null>(entry === null ? null : `folder-screen:${entry}`, null);
  // Stays set until the landing is on show, so the screen left behind is not drawn again on the way.
  const [leaving, setLeaving] = useState<string | null>(null);
  const strands = folder !== null && entry !== null && openedIn !== null && openedIn !== folder && !drawn;
  const landing = landingOfFolder(folder, shape) ?? "map";

  useEffect(() => {
    if (folder !== null && entry !== null && !strands && openedIn !== folder) setOpenedIn(folder);
  }, [entry, folder, openedIn, setOpenedIn, strands]);

  const isBesideMap = !isMapCanvasRoute(pathname) && !isAllProjectsRoute(pathname);
  useEffect(() => {
    if (folder !== null && !strands && isBesideMap) rememberEnteredFolder(folder);
  }, [folder, isBesideMap, strands]);

  const asked = useRef<string | null>(null);
  useEffect(() => {
    if (!strands || asked.current === entry) return;
    asked.current = entry;
    setLeaving(pathname);
    if (!vault.isNewlyMade) toast.show(t("folderLanding", { folder: vault.handle?.name ?? "", page: t(landing) }), "info");
    void navigate({ ...DESTINATION_ADDRESS[landing], replace: true });
  }, [entry, landing, navigate, pathname, strands, t, toast, vault.handle, vault.isNewlyMade]);
  if (leaving !== null && leaving !== pathname) setLeaving(null);

  if (strands || leaving === pathname) {
    return <div data-testid="folder-screen-leaving" data-route-loading="true" aria-busy="true" className="min-h-full bg-[color:var(--color-canvas)]" />;
  }
  return children;
}
