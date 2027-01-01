import { useEffect, useState } from "react";
import { useArrivingManifest, useLocalVaultState } from "@/entities/vault-session";
import { useLocation, useNavigate } from '@tanstack/react-router';
import { DESTINATION_ADDRESS } from "@/shared/config/destinations";
import { isEnteredFolder, rememberEnteredFolder } from "@/shared/lib/navigation/entered-folder";
import { landingOfFolder } from "@/shared/lib/navigation/folder-landing";
import { cancelMapNavigation } from "@/shared/lib/navigation/map-navigation-pending";
import { contentsOfFolder } from "@/shared/lib/vault-folder/folder-contents";
import { getTauriVaultRootPath } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";

/**
 * True while the map view must not draw: a folder with no map is on its way to its own first screen (`landingOfFolder`),
 * or a folder arriving in parts has brought no concept yet, so the map would be empty. Shapes are read
 * per render, unmemoized, because memo dependencies kept a switched-away folder alive (`vault-switch-release`).
 * A folder of documents opens on its Wiki and code on Work, but a person who goes to the map from there stays: its
 * empty map says how to begin one.
 */
export function useMapWaitsForFolder(mapEntryTicket: number | null): boolean {
  const vault = useLocalVaultState("handle", "manifest", "status");
  const arriving = useArrivingManifest();
  const navigate = useNavigate({ from: '/$locale' });
  const loaded = vault.status === "loaded" && vault.manifest ? contentsOfFolder(vault.manifest).shape : null;
  const folder = vault.handle ? getTauriVaultRootPath(vault.handle) ?? vault.handle.name : null;
  const isMapAddress = useLocation({ select: ({ pathname }) => /\/topology\/?$/.test(pathname) });
  // Kept from the arrival on, so the pane that leaves does not turn into the map on its way out.
  const entry = useLocation({ select: ({ state }) => state.__TSR_key });
  const arrivedFor = () => (isMapAddress && folder !== null && isEnteredFolder(folder) ? folder : null);
  const [{ at, wentToMapOf }, setArrival] = useState(() => ({ at: entry, wentToMapOf: arrivedFor() }));
  // The map may stay on show between two addresses of its own: pressed again, it is gone to again.
  if (at !== entry) setArrival({ at: entry, wentToMapOf: arrivedFor() ?? wentToMapOf });
  const landing = landingOfFolder(folder, loaded);
  const leavingFor = (landing === "library" || landing === "workStatus") && folder !== null && wentToMapOf === folder ? null : landing;
  const noConceptYet = arriving !== null && !contentsOfFolder(arriving).shape.map;
  useEffect(() => {
    if (!leavingFor) return;
    cancelMapNavigation(mapEntryTicket);
    // From here on the map is where a person goes, also one who presses it before the other screen is drawn.
    if (folder !== null) rememberEnteredFolder(folder);
    void navigate({ ...DESTINATION_ADDRESS[leavingFor], replace: true });
  }, [folder, leavingFor, mapEntryTicket, navigate]);
  return leavingFor !== null || noConceptYet;
}
