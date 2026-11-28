import type { NavRailContextAddresses } from "@/widgets/app-nav-rail";
import type { AppAddress } from "@/shared/lib/navigation/app-address";

export function navRailContextAddresses(
  documentAddress: AppAddress | null,
): NavRailContextAddresses | null {
  return documentAddress ? { docs: documentAddress } : null;
}
