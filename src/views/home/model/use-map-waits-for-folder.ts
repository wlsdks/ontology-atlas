import { useEffect } from "react";
import { useArrivingManifest, useLocalVaultState } from "@/entities/vault-session";
import { useNavigate } from '@tanstack/react-router';
import { DESTINATION_ADDRESS, landingForVaultShape } from "@/shared/config/destinations";
import { cancelMapNavigation } from "@/shared/lib/navigation/map-navigation-pending";
import { contentsOfFolder } from "@/shared/lib/vault-folder/folder-contents";

/**
 * True while the map view must not draw: a folder with no map is on its way to the Library or
 * an organization folder's first screen (`landingForVaultShape`),
 * or a folder arriving in parts has brought no concept yet, so the map would be empty. Shapes are read
 * per render, unmemoized, because memo dependencies kept a switched-away folder alive (`vault-switch-release`).
 */
export function useMapWaitsForFolder(mapEntryTicket: number | null): boolean {
  const vault = useLocalVaultState("manifest", "status");
  const arriving = useArrivingManifest();
  const navigate = useNavigate({ from: '/$locale' });
  const loaded = vault.status === "loaded" && vault.manifest ? contentsOfFolder(vault.manifest).shape : null;
  const leavingFor = landingForVaultShape(loaded);
  const noConceptYet = arriving !== null && !contentsOfFolder(arriving).shape.map;
  useEffect(() => {
    if (!leavingFor) return;
    cancelMapNavigation(mapEntryTicket);
    void navigate({ ...DESTINATION_ADDRESS[leavingFor], replace: true });
  }, [leavingFor, mapEntryTicket, navigate]);
  return leavingFor !== null || noConceptYet;
}
